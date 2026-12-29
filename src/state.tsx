// Global app state: bridge health, account, resources, config, the tasks
// document, and the runner status (event-driven). Pages read this via
// useApp(); page-local data (battle snapshots, arena boards) stays local.

import { teamT } from "./planCopies";
import {
  battleOnScreen,
  battleOnScreenRead,
  clearBackgroundRun,
  clearLiveBattle,
  handAutoOver,
} from "./battleGate";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  changesGame,
  type ShownIn,
  api,
  DEFAULT_RUN_STOP_AFTER_MISSES,
  DEFAULT_RUN_TIMES,
  BACKEND_MSG,
  CONFIG_SAVED_EVENT,
  SFC_SELLFILE_EVENT,
  SYNC_BULK_READY_EVENT,
  uiMsg,
  uiMsgFromError,
  uiMsgOfError,
  type AccountView,
  type AppConfig,
  type BattleSnapshot,
  type BattleUnit,
  type BridgeHealth,
  type Decisions,
  type PlaceCost,
  type ResourceMap,
  type SfcFeed,
  type StoreAccountRow,
  listenHere,
} from "./api";
import { useT } from "./i18n";
import { type SfcSelectionFeed, useSfcSelectionFeed } from "./filters/sfcVerdicts";
import {
  condReads,
  goalSteps,
  makeAheadGuard,
  type CondReads,
  type SearchNote,
  type SearchProgress,
} from "./aheadGuard";
import { battleGoalWord } from "./playAheadText";
import { atEndInput } from "./playAhead";
import { playAheadStore, teamQuestion } from "./playAheadStore";
import {
  leaveBattle,
  runTurns,
  silence,
  silentFor,
  STALL_MS,
  stallWatch,
  type RunEnd,
} from "./battleRunner";
import { playedAheadTurn, stopDrive } from "./planDrive";
import { PICKER_POLL_MS, PICKER_WAIT_MS } from "./inBattle";
import { gapLeftMs } from "./battleGap";
import { DEFAULT_BATTLE_GAP_SECONDS, MAX_BATTLE_GAP_SECONDS } from "./appConsts";
import {
  defaultPick,
  hasPlace,
  pickerTooMany,
  placeOfStageId,
  placeStageId,
  placeSwitches,
} from "./fightPlace";
import { isPool } from "./teamFight";
import { teamOnBoard } from "./kits";
import { damageDealt } from "./states";
import {
  type FieldedTeam,
  atEndSpeaks,
  atEndVerdict,
  goalAimOf,
  verdictMeets,
  teamPlanOf,
  type TeamPlan,
  runDrives,
  runPrePlay,
  teamDrivenBy,
  switchesOf,
  switchesOfWay,
  wayPlayed,
  evaluateRules,
  ruleSummary,
  slotTriples,
  type TrialState,
  newFightHow,
  type FightHow,
  type FightWay,
  searchOf,
  type AtEndVerdict,
} from "./plans";
import { resourceLabel } from "./components";
import gameSurface from "./gameSurface";
import { payNext } from "./placeCost";
import { placeCryptKey } from "./keyLegs";
import { loadFactionLabels } from "./rosterPicker";
import { loadBlessingSkills, loadRelicSkills } from "./champIdentity";
import { loadIgnoreDefSets } from "./optimizer/model";
import { keepIfSame, sleep } from "./uiSession";
import { localValue } from "./storage";
import { devLog } from "./devLog";
import { loadGameArt } from "./shippedArt";
import { mergeConfig } from "./configMerge";
import { takeModuleSettings } from "./modules";
import { recentPaceFrom, type PaceMark } from "./runPace";
import { isMainWindow, windowAccount } from "./windowRole";

const POLL_MS = 3000;
/** A re-entry that met a silent bridge: how long the bridge gets to come back,
 *  how long a battle gets to show once it has, how often both are asked, and
 *  how many presses an outage may cost (docs/battle-runs.md). */
const REENTER_OUTAGE_MS = 90_000;
const REENTER_HUD_MS = 20_000;
const REENTER_POLL_MS = 2_000;
const REENTER_OUTAGE_RETRIES = 2;
export const RESOURCE_POLL_MS = 10000;
/** How often the app asks the game whether anything changed. Cheap now:
 *  the sync probes the artifact dictionary's modification counter
 *  (~27 ms) and only pays the ~4.5 s bulk read when it moved, so this is a
 *  27 ms question at human reaction time, not a 4.5 s one. */
const LIVE_SYNC_POLL_MS = 3000;
/** Floor between syncs, whatever asks — the poll, a refocus, or both at once.
 *  Guards against a refocus landing on top of a tick, not against the poll
 *  itself (the probe is cheap; a real read is rare). */
const FOCUS_SYNC_MIN_MS = 2000;
/** The account this window showed last, shown again on the next start. */
const lastAccount = localValue("window", "ruestmeister.lastAccount");

type AppState = {
  health: BridgeHealth | null;
  online: boolean;
  /** The creator's gear feed, served from app start. Null until probed. */
  sfcFeed: SfcFeed | null;
  account: AccountView | null;
  resources: ResourceMap | null;
  /** The same account's resources keyed by the GAME'S resource ids (the
   *  keys resource-icons.json names and draws) — what the nav rail shows. */
  resourceIds: ResourceMap | null;
  config: AppConfig | null;
  /** Whether the config read has RESOLVED — either way (see `readConfig`).
   *
   *  `config` starts null and only that read fills it, so "null" cannot tell
   *  "still loading" from "there was nothing to read". A surface that waits
   *  for the configured defaults before decoding (the Optimizer's store load,
   *  whose settings base is seeded from them) must wait on THIS: gating on
   *  `config` itself leaves it loading forever when every read fails. */
  configSettled: boolean;
  saveConfig: (config: AppConfig) => Promise<void>;
  dev: boolean;
  /** The live game account's id (null while offline). */
  liveAccount: string | null;
  /** Accounts known to the per-account store (index.db): the user's own first, newest sync first. */
  accounts: StoreAccountRow[];
  /** The account the APP is viewing — follows the live game automatically,
   *  switchable from the status header when several are stored. */
  viewAccount: string | null;
  setViewAccount: (accountId: string) => void;
  /** Shows the open game `accountId` is in: here, or in a window of its own
   *  while this one plays or another has it. */
  showAccount: (accountId: string) => Promise<ShownIn>;
  /** After a file was written over the store (a backup restored, an account
   *  imported): the account list and every page read it again. A page left on
   *  what it held would write the old teams back with its next save. */
  reloadStore: () => Promise<void>;
  /** Deletes a stored account; the app views another when it showed this one. */
  forgetAccount: (accountId: string) => Promise<void>;
  /** THE app-wide store sync (one refresh vocabulary — no per-page refresh).
   *  Reads vault + champions + stats from the live game into index.db.
   *  `quiet` suppresses the header spinner/error — for the background poll. */
  sync: (quiet?: boolean) => Promise<void>;
  syncing: boolean;
  syncError: string | null;
  /** Bumps after every completed sync — store-reading pages reload on it. */
  syncEpoch: number;
  /** Bumps when SellfileCreator hands over a sellfile — what re-reads the
   *  verdicts. Separate from `syncEpoch` on purpose: a sellfile changes no
   *  gear, so it must not re-decode the account. */
  sellfileEpoch: number;
  /** The last gear selection SellfileCreator pushed, with the counter saying
   *  how many pushes ago. Held HERE, above the screens, because SFC clicks
   *  whatever page is showing: a listener that lived on the Gear screen
   *  simply lost a selection pushed while the user was elsewhere. The Gear
   *  screen adopts it on mount as well as on arrival. */
  sfcSelection: SfcSelectionFeed;
  /** Whether the Gear screen's Mirror toggle is on. Lifted OUT of that
   *  screen because the app has to know it without mounting the screen: a
   *  Mirror that is on keeps the Gear page mounted (hidden) behind whatever
   *  page is showing, so it goes on driving the game's sell ticks while the
   *  user works in the creator (leaving the screen
   *  tore Mirror's read loop down and the ticks simply stopped). Session
   *  state like the toggle always was, never persisted. */
  mirrorOn: boolean;
  setMirrorOn: (on: boolean) => void;
  /** Is the bridge parked? While it is, NOTHING asks the game anything: the
   *  health probe, the resource snapshot and the live sync all hold, which is
   *  the point of the switch — the reason to press it
   *  is that the game is needed for something else, and a pause that keeps
   *  reading has not freed it up.
   *
   *  Session state, never persisted: a pause is
   *  "leave it alone for a minute", and one that survived a restart would
   *  read as the app being broken with nothing on screen saying why.
   *
   *  Health is NOT cleared while parked — the last reading stays, dimmed to
   *  neutral by the badge, so resuming does not blank every gated surface in
   *  the window for the length of one probe. */
  bridgePaused: boolean;
  setBridgePaused: (paused: boolean) => void;
  /** Is the creator's gear exchange parked? The socket Rust serves stays up
   *  (it is not ours to close from here, and rebinding it on every press
   *  would risk losing the port); what holds is the app ACTING on it — an
   *  inbound selection is dropped rather than adopted, so the creator cannot
   *  move this app's selection while it is parked. Session state, as above. */
  creatorPaused: boolean;
  setCreatorPaused: (paused: boolean) => void;
  /** Holds the live poll's background sync while `held` — keyed and COUNTED,
   *  so two holders never release each other even when they share one key
   *  (the equip dialog and the queue's auto-equip both hold `EQUIP_SYNC_HOLD`).
   *  Every `true` needs its own `false`. Releasing the LAST hold syncs once
   *  right away, so whatever the game did meanwhile lands then. Mirror holds
   *  it while it ticks the game's sell screen: every tick moves the vault's
   *  change counter, and the poll answered each burst with a full 3–4 s
   *  vault read on the game's main thread for a vault that had not changed. */
  holdLiveSync: (key: string, held: boolean) => void;
  /** PLAY: opens the team's place (or uses the picker already open), fields
   *  the team on the picker and starts (or joins the fight already running),
   *  drives every allied turn by the team's plan — or lets the game play it,
   *  per the team's switches — and at the end lets the battle goal retry, within
   *  the budget. Then again, `options.times` battles in all, stopping after
   *  `options.stopAfterMisses` missed battle goals in a row. Resolves when the last fight
   *  ends or the run is stopped, with the run's last published state. */
  startBattleRun: (fieldedTeam: FieldedTeam, options?: RunOptions) => Promise<BattleRun>;
  /** STOP (docs/battle-runs.md): the run ends now and the app gets out of
   *  the battle, spending as little as the place allows — it gives the
   *  battle up and leaves its result screen without accepting. `closeGame`
   *  is the Demon Lord's Stop, asked for first: every ENDED battle there
   *  takes its key, so the game is closed and started again instead. */
  stopBattleRun: (how?: { closeGame?: boolean }) => void;
  /** The team run as it stands now, for a caller that acts at call time (an
   *  agent tool) and must not re-render with every poll — a reader that
   *  draws the run takes `useBattleRun()`. */
  battleRunNow: () => BattleRun | null;
  pauseBattleRun: (on: boolean) => void;
  /** Stops AFTER the battle being fought — the multi-run's own Stop. */
  finishBattleRun: () => void;
  /** While a checked-ahead battle looks for better moves: stop looking and
   *  play the best moves found so far. */
  playBestSoFar: () => void;
};

/** What ONE sitting asks of a team — typed differently every evening, so it
 *  lives on the run and is never stored on the team. */
export type RunOptions = {
  /** Battles in a row; 0 = until stopped. */
  times: number;
  /** Stop after this many missed battle goals in a row; 0 = never. */
  stopAfterMisses: number;
  /** Field the team on the picker the game already has open, instead of
   *  opening the team's own place first. */
  useHere: boolean;
  /** How it fights — chosen where the run is started (a team stores no way; every Play, routine leg and key leg
   *  says its own). */
  how: FightHow;
  /** DRIVE'S START (a battle we start is a run): the
   *  run opens, fields and starts as Play does, then pauses before its first
   *  turn of ours, for Drive to step. */
  pauseOnStart?: boolean;
  /** Starts held: a routine paused before this leg's battle stays paused,
   *  and Resume plays it in its own way. */
  paused?: boolean;
  /** Each turn's plan by who acts, instead of the team's: a Tag Team series
   *  fields three teams, each with its own plan. */
  planFor?: (actor: BattleUnit, snap: BattleSnapshot) => TeamPlan | null;
  /** Hears each battle the moment it is over (a routine's team step logs
   *  it then, not at the run's end). The run waits for its answer before it
   *  enters the place again: `"end"` ends the run there, `done` (a farm
   *  that swaps its team or met a stop rule). */
  onBattle?: (r: BattleRecord) => void | "end" | Promise<void | "end">;
  /** Hears each battle the run itself starts (the first, a retry, the
   *  next), once the time between battles is over; not a fight it joined. */
  onStart?: () => void;
  /** The farm run playing these battles: each is tagged with it, so the
   *  battle history shows the run as one row. */
  farmRunId?: string;
  /** The game's Saved Teams (preset ids) the team is, put back on the picker
   *  before every start. Opening a stage shows the team last PLAYED there and
   *  forgets a Saved Team chosen but not played (SSOT
   *  `arena.savedTeams._selectedComment`); fielded as itself, it brings its
   *  skill instructions, and a start with the same champions keeps it. */
  presets?: readonly number[];
};

/** One sitting's default: one battle, stop on the first loss (the game's
 *  own Multi-Battle behaviour), at the team's place. */
export const ONE_BATTLE: RunOptions = {
  times: DEFAULT_RUN_TIMES,
  stopAfterMisses: DEFAULT_RUN_STOP_AFTER_MISSES,
  useHere: false,
  how: newFightHow(),
};

/** Each team's plan as last edited, by team id — what a run plays each turn,
 *  so an edit made while it plays counts from the next turn.
 *  Its battle goal stays the one it was started with: an arena leg
 *  plays a copy whose battle goal it changed. */
const editedPlans = new Map<string, Pick<FieldedTeam, "plan" | "named">>();

/** The Teams page says what a team's plan is now. */
export function noteEditedPlan(team: Pick<FieldedTeam, "id" | "plan" | "named">) {
  editedPlans.set(team.id, { plan: team.plan, named: team.named });
}

/** HOW A RUN IS DRIVEN, as last set — app-wide, kept only while the app is
 *  open: every start is one battle, stop after one miss
 *  (they were kept across starts before, and a forgotten 0 kept a
 *  Play going). The Run card and the Teams page's Play menu read and set the
 *  same values, Super raid among them:
 *  it is a cost of the run, not a way of fighting. */
export type RunSettings = Pick<RunOptions, "times" | "stopAfterMisses"> & {
  superRaid: boolean;
};

let runSettings: RunSettings = {
  times: ONE_BATTLE.times,
  stopAfterMisses: ONE_BATTLE.stopAfterMisses,
  superRaid: false,
};
const runSettingsListeners = new Set<() => void>();

export const rememberedRunSettings = (): RunSettings => runSettings;

export function setRunSettings(patch: Partial<RunSettings>) {
  runSettings = { ...runSettings, ...patch };
  runSettingsListeners.forEach((l) => l());
}

export function useRunSettings(): RunSettings {
  return useSyncExternalStore(
    (l) => {
      runSettingsListeners.add(l);
      return () => runSettingsListeners.delete(l);
    },
    () => runSettings,
  );
}

/** A run of `pick` with the settings as they stand. */
export function rememberedRunOptions(pick: PlayPick, useHere = false): RunOptions {
  const { superRaid, ...numbers } = runSettings;
  return { ...numbers, useHere, how: { ...pick, superRaid } };
}

/** The run Drive starts when there is no battle to drive yet (`startDrive`'s
 *  `startRun`): the team's run, paused before its first turn of ours. Every
 *  door to Drive — the plan toolbar, the agent tool — starts this one. */
export function driveRunOptions(useHere: boolean): RunOptions {
  return {
    ...rememberedRunOptions({ way: "plan", prePlay: "off" }, useHere),
    pauseOnStart: true,
  };
}

/** A Play press's pick: its battle mode and its pre-play. */
export type PlayPick = Pick<FightHow, "way" | "prePlay">;

/** HOW EACH TEAM'S PLAY PRESS FIGHTS, as picked in its caret — by team id,
 *  kept only while the app is open (pre-play beside
 *  the way): the Teams page and the Battle page read
 *  the same pick, so a screen change never asks again. A team with no pick
 *  plays its default (`defaultPick`). */
const pickedPlays = new Map<string, PlayPick>();
const pickedPlayListeners = new Set<() => void>();

export function pickPlay(teamId: string, pick: PlayPick) {
  pickedPlays.set(teamId, pick);
  pickedPlayListeners.forEach((l) => l());
}

/** The pick for `teamId` outside React (an agent tool); null for none. */
export const pickedPlayOf = (teamId: string): PlayPick | null => pickedPlays.get(teamId) ?? null;

/** The pick for `teamId`, or null for none; re-renders when any pick moves. */
export function usePickedPlay(teamId: string | null): PlayPick | null {
  return useSyncExternalStore(
    (l) => {
      pickedPlayListeners.add(l);
      return () => pickedPlayListeners.delete(l);
    },
    () => (teamId == null ? null : (pickedPlays.get(teamId) ?? null)),
  );
}

/** How `team`'s Play press fights: `picked` in its caret, else `inGame`
 *  (the picker's own boxes, for the team in the game: no pre-play), else
 *  its default — `auto` where a plan-driven way has no plan to drive. The
 *  one rule for the Run card, the Teams page and the agent tool. */
export function pressPickOf(
  team: Pick<FieldedTeam, "place" | "plan" | "search">,
  picked: PlayPick | null,
  inGame?: FightWay,
): PlayPick {
  const pick = picked ?? (inGame ? { way: inGame, prePlay: "off" as const } : defaultPick(team));
  return { ...pick, way: wayPlayed(pick.way, team.plan.length > 0) };
}

/** `pressPickOf` for `team`'s pick this sitting; re-renders when it moves. */
export function usePressPick(
  team: Pick<FieldedTeam, "id" | "place" | "plan" | "search"> | null,
): PlayPick {
  const picked = usePickedPlay(team?.id ?? null);
  return team ? pressPickOf(team, picked) : { way: "auto", prePlay: "off" };
}

/** How one battle of a run ended — `unknown` when nothing was recorded (a
 *  quick battle has no scene, so the recorder never sees it). */
export type FightResult = "won" | "lost" | "unknown";
/** A result as a log keeps it: won, lost, or null where it is not known. */
export const wonOf = (r: FightResult | undefined): boolean | null =>
  r === "won" ? true : r === "lost" ? false : null;
/** One battle of a run, as the Record card sums them: its result, how many
 *  turns it took and how long — null where the recorder never saw it. */
export type BattleRecord = {
  result: FightResult;
  turns: number | null;
  ms: number | null;
  /** When it was over, on the app's clock — the run's pace is measured
   *  from these, so "time left" re-corrects at every battle's end. */
  endedMs: number;
  /** Its battle goal was not met: the retries ran out, or — for a team with no
   *  battle goal — it was lost. What "stop after N missed goals" counts. */
  missed: boolean;
  /** The Super Raid factor the game fought it at (1 = none); null when the
   *  recorder did not read it. */
  multiplier: number | null;
};

/** How long a start is given to show the battle HUD before "no battle
 *  started" — the Rust start already waited most of this itself. */
const HUD_WAIT_MS = 20_000;
/** One poll while the GAME plays a fight (auto battle): the end is a
 *  second late at worst, and a run of ten is not slowed by it. */
const GAME_POLL_MS = 1000;
/** How often the turn count is read while the game plays (the stall watch). */
const STALL_TURNS_READ_MS = 15_000;
/** The shortest a quick battle is given before its result screen is
 *  looked for; one short beat lets the game's own screens settle. */
const QUICK_SETTLE_MS = 2000;
/** The longest a quick battle is waited for: the Demon Lord's overlay counts
 *  its damage up for a while before the result comes. */
const QUICK_RESULT_WAIT_MS = 90_000;
/** How long a tag keeps trying to reach the recorder. The team is fielded a
 *  beat before the recorder opens the fight, and the recorder polls the engine
 *  sub-second — a handful of seconds covers a slow scene load without keeping
 *  a stale tag alive into the next fight. */
const TAG_TRIES = 8;
const TAG_RETRY_MS = 500;

/** How often a play-ahead battle asks for its play-ahead before it gives the
 *  try up as unjudgeable. Each ask is a whole play-ahead, so a handful is
 *  minutes; past that something is wrong that another ask will not mend. */
const AHEAD_HOLD_TRIES = 4;
/** How long a run gives the recorder to read the RESULT SCREEN after the
 *  HUD closes, before settling for the board. The recorder reads that screen
 *  off the polling loop a beat after the close, and the run used to read the
 *  outcome the same instant and then shut the screen — so a Spider's Den win
 *  (boss down, spiderlings standing, no side wiped) counted as "result not
 *  seen" twice in a row. */
const OUTCOME_TRIES = 12;
const OUTCOME_RETRY_MS = 400;

/** The last recorded fight's result, as the aim's at-end lane reads it: the
 *  result screen's own verdict where the recorder read it; else the board —
 *  won when the enemy side is wiped, lost when ours is, unknown when neither
 *  says. `fight` is what the turn loop kept of it — its boards and its
 *  trials — so the lane reads what the play-ahead's judge reads
 *  (`atEndInput`). */
async function lastOutcome(fight: {
  timeline: BattleSnapshot[];
  trials: TrialState | null;
}): Promise<{
  won: boolean | null;
  /** How many turns the recorder saw, and how long since the fight began. */
  turns: number;
  ms: number;
  /** The damage our side dealt, off the last board. */
  damage: number;
  multiplier: number | null;
  input: Parameters<typeof evaluateRules>[1];
} | null> {
  const fights = await api.recorderFights().catch(() => []);
  const last = fights[fights.length - 1];
  if (!last || last.turns === 0) return null;
  const snap = await api.recorderSnapshot(last.index, last.turns - 1).catch(() => null);
  if (!snap) return null;
  const read = atEndInput(
    snap,
    fight.timeline,
    last.won ?? null,
    (Date.now() - last.started_ms) / 1000,
    fight.trials,
  );
  if (!read) return null;
  return {
    won: read.won,
    turns: last.turns,
    ms: Date.now() - last.started_ms,
    damage: damageDealt(snap),
    multiplier: last.multiplier || null,
    input: read.input,
  };
}

/** A team run — what is playing, how it is going, and what the plan and
 *  the aim decided, turn by turn (the move list's second lines). It stays
 *  after the fight ends (`done`), so the record keeps its decisions until
 *  the next Play or a Stop. */
export type BattleRun = {
  teamId: string;
  /** The team AS IT WAS FIELDED — the Battle page draws its champions and
   *  Rerun plays it once the picker that held it is gone (the team in the
   *  game has no stored copy: after a run the cards
   *  vanished and Rerun did nothing). */
  team: FieldedTeam;
  /** Latest progress line (what was fielded, then turn by turn). */
  note: string;
  /** Which try of the CURRENT battle this is — the battle goal's retry budget
   *  counts these. */
  attempt: number;
  decisions: Decisions;
  done: boolean;
  /** What the sitting asked for — Rerun plays it again. */
  options: RunOptions;
  /** The battle being fought, 1-based. */
  battle: number;
  /** Every battle over so far, oldest first — what the Record card sums. */
  results: BattleRecord[];
  /** When the run started, for its pace and what is left. */
  startedMs: number;
  /** When it ended — null while it plays. "Time so far" stops here. */
  endedMs: number | null;
  /** Why it ended; null while it runs. One of the four endings every level
   *  shares (docs/battle-runs.md): it did what it was asked, you stopped it,
   *  a limit it was given ended it (`limit` says which), or something broke
   *  (`note` says what). */
  endReason: RunEnding | null;
  limit: RunLimit | null;
  /** What one battle here costs, and when — read once as the run starts;
   *  null where the price is not read. */
  cost: PlaceCost | null;
  /** The last battle's result is still on screen and was NOT accepted, so
   *  the key it would have spent is kept. Only where a result is charged on
   *  accept (the Hydra, the Chimera). */
  unaccepted: boolean;
  /** What the run is doing THIS SECOND; null once it is over. A kind plus
   *  values, worded where it is drawn (`runStepWords`, src/runConsole.tsx)
   *  — the Record card's Now line and its log read it, and nothing branches
   *  on the `note`'s sentence (SSOT #3). */
  step: RunStep | null;
  /** When the try now playing began (ms); null before the first, and 0 for a
   *  fight the run JOINED — one already running owns no stamp of ours, so
   *  every recorded fight passes. What a screen needs to tell this try's
   *  fight from the one before it: for a moment after a restart the recorder
   *  still shows the previous fight. A LABEL, not the try's clock — how long
   *  a try took is `TryStat.ms`. */
  tryStartedMs: number | null;
  /** Every try of this run that is OVER, oldest first — what the Record
   *  card's try rows sum (how many, the turn a give-up came on, the trials a
   *  try got done). A retry is not a battle, so these are the numbers that
   *  move while a run retries until its battle goal is met. */
  tries: TryStat[];
  /** How the try BEFORE this one ended; null on the first. Words for a
   *  hover, never a row. */
  lastTry: TryEnd | null;
};

/** A team is PLAYING a play-ahead battle: it plays ahead itself, so no
 *  screen plays ahead on its account — between the
 *  run's own asks too. */
export const runPlaysAhead = (run: BattleRun | null): boolean =>
  run != null && !run.done && runPrePlay(run.options.how, run.team) !== "off";

/** The four endings (docs/battle-runs.md). Only `failed` leaves the game in
 *  a state nobody checked. */
export type RunEnding = "done" | "you" | "limit" | "failed";

/** Which limit ended a run — each an end the team or the sitting asked for. */
export type RunLimit =
  /** A battle goal rule said stop playing. */
  | { k: "goalStop" }
  /** The retry budget ran out and the battle goal says stop then. */
  | { k: "retriesUsed"; n: number }
  /** Battles in a row missed their battle goal. */
  | { k: "misses"; n: number }
  /** Not enough of what the next battle costs. */
  | { k: "outOf"; resource: string; need: number; have: number };

/** One finished try, as numbers. */
export type TryStat = {
  /** When the try ended (ms). */
  endedMs: number;
  /** It played moves found by looking for better moves, not the plan's own. */
  found: boolean;
  /** How the look for better moves went, where one looked. */
  search?: SearchNote;
  /** The battle turn the live fight was played to; null = not played — its
   *  play-ahead gave it up before a move of ours (checked ahead), so its
   *  numbers are the play-ahead's. */
  playedTo: number | null;
  /** The answer its result screen got (docs/battle-runs.md), and the at-end
   *  rule that gave it — for a try its play-ahead gave up, the rule that
   *  answered the PREDICTED result; null = the lane's Otherwise or the
   *  result itself. */
  answer: AtEndVerdict;
  answerRule: string | null;
  /** What gave it up EARLY, the battle goal's first step: a during rule or
   *  the plan's GIVE UP skill priority — for a try its play-ahead gave up, what
   *  would have given the predicted battle up. Null = not given up, or a
   *  play-ahead that played to the end and found its result a retry. */
  early: TryCause | null;
  /** What the conditions of its goal rules read, by condition id: a try
   *  its play-ahead gave up, where the play-ahead ended; a try played out,
   *  on its result. Null where nothing was read (a rule that gave it up
   *  live keeps no values). */
  reads: CondReads | null;
  /** The Chimera's trial panel where it ended (the play-ahead's for a try not
   *  played); null elsewhere. */
  trialState: TrialState | null;
  /** GIVEN UP before its end — by the battle goal's during lane, the plan's GIVE UP
   *  skill priority or the play-ahead guard — rather than played out to a result. */
  gaveUp: boolean;
  /** Given up by its PLAY-AHEAD: its damage, turn and trials are what the
   *  play-ahead said the battle would come to, not what the live fight did
   *  (it was cut on its first turns). */
  ahead: boolean;
  /** The BATTLE turn the battle ends on: a try played out, its last; a try
   *  given up by its play-ahead, the turn the play-ahead found (where the
   *  battle goal's rule fires or the fight ends); a try given up by a rule live,
   *  the turn it fired on. Null where none is known. */
  turn: number | null;
  /** Chimera trials: what a try PLAYED OUT got done, and for a try given up
   *  what its play-ahead said the battle would get done. Null outside the
   *  Chimera. */
  trials: number | null;
  /** How long the battle RUNS, in turns: a try played out, its own; a try
   *  given up, where its play-ahead said it would have ended. */
  turns: number | null;
  /** The damage our side dealt: a try played out, the battle's own; a try
   *  given up, what its play-ahead said the battle would deal. */
  damage: number | null;
  /** WHAT DECIDED IT: for a try given up, what gave it up; for a try played
   *  out, the At the end rule that acted. Null where nothing says. */
  by: TryCause | null;
  /** How long the try took, start to end. */
  ms: number;
};

/** A plan skill priority or a battle goal rule, by id — numbered where it is shown, so an
 *  edit to the plan or the battle goal never leaves a stale number behind. `none`:
 *  no rule matched (a loss with no rule to say otherwise, or the battle goal's
 *  otherwise). `unread`: the result could not be read, so no rule was asked
 *  and the try was retried. */
export type TryCause =
  { k: "skillPriority" | "rule"; id: string } | { k: "none" } | { k: "unread" };

/** One thing a run does, as the Record card's Now line names it. */
export type RunStep =
  | { k: "opening" }
  | { k: "starting"; n: number }
  | { k: "waitingStart" }
  /** A play-ahead is asked for; `damage`: what our side had dealt when it
   *  was asked — its streamed rows add to it (the Last tries' live row). */
  | { k: "ahead"; damage?: number }
  /** The plan alone misses the battle goal: a better line is being searched
   *  for — what the plan deals, and the best found so far. */
  | ({ k: "searching" } & SearchProgress)
  | {
      k: "playing";
      turn: number;
      /** The damage our side has dealt so far — the Last tries' live row. */
      damage?: number;
      /** The turn the play-ahead said this battle ENDS on; null where none
       *  did. With `from` — the turn the pace is measured from, and when: the
       *  latest turns' (`recentPaceFrom`) — it is what the Record card's time
       *  left is worked out from. */
      end?: number | null;
      from?: { turn: number; ms: number };
      /** The game's Auto plays this turn, not the plan. */
      auto?: boolean;
    }
  | { k: "gamePlays" }
  | { k: "givingUp"; why: string }
  | { k: "waitingResult" }
  | { k: "accepting" }
  | { k: "reentering"; tryN: number }
  /** The time between battles (Settings) is not over yet: the next start
   *  waits for it. */
  | { k: "gap" };

/** How a try ended. `why` is a finished line in the user's language — the
 *  play-ahead's own verdict or a rule's summary — shown as it was said. */
export type TryEnd =
  | { k: "gaveUp"; turn: number | null; why: string }
  | { k: "retried"; why: string }
  | { k: "playedOut"; turns: number | null };

const AppContext = createContext<AppState | null>(null);

/** The team run's live state — apart from `AppState` because it changes on
 *  every poll of a run (each `publish`, about 350 ms): inside the app's one
 *  value it re-rendered every `useApp()` reader, the top bar and the sidebar
 *  included, for a field almost none of them reads. The run's ACTIONS stay
 *  in `AppState`: they never change. */
export type BattleRunState = {
  /** The team currently being played turn by turn, null when none.
   *  App-level on purpose: testing a team jumps to the battle board, which
   *  unmounts the Teams page — a run owned there would stop mid-fight. */
  battleRun: BattleRun | null;
  /** A run that plays the turns itself is PAUSED: the next turn of ours is
   *  left standing in the game (a manual fight waits as long as it takes)
   *  until this is lifted. The enemy's moves up to that turn still land; a
   *  fight the GAME plays is not ours to hold. */
  battleRunPaused: boolean;
};

const BattleRunContext = createContext<BattleRunState | null>(null);

/** The team run being played and whether it is paused (`BattleRunState`). */
export function useBattleRun(): BattleRunState {
  const state = use(BattleRunContext);
  if (!state) throw new Error("useBattleRun outside AppProvider");
  return state;
}

export function useApp(): AppState {
  // React 19's `use` rather than `useContext` — same read, but it is the API
  // that keeps working if this ever moves inside a condition.
  const state = use(AppContext);
  if (!state) throw new Error("useApp outside AppProvider");
  return state;
}

/**
 * The app state where there may not be one — null instead of a throw.
 *
 * For a component that also renders OUTSIDE the app's tree. The card
 * rasterizer (`cardShot.tsx`) draws real champion cards into a detached React
 * root, and context does not cross `createRoot`: the one `useApp()` down in
 * `ChampSummary` threw there, nothing committed, and the picture failed with
 * "video stage did not render" — the empty host, not the actual cause.
 *
 * Deliberately NOT a second `AppProvider` on the stage: this provider owns
 * the live polls, the account read and the run timer, so a hidden stage
 * mounting one would quietly double every poll into the game. A reader that
 * can answer "no app here" is the smaller truth — the caller then falls back
 * to the same default it already had for a config that has not loaded yet.
 */
export function useAppOptional(): AppState | null {
  return use(AppContext);
}

/** How many times the one-shot config read is retried before it gives up on
 *  the stored file and asks for the factory defaults instead. Small on
 *  purpose: `get_config` is infallible Rust-side (it clones a value already in
 *  memory), so a rejection means the IPC bridge itself is not answering yet —
 *  which either clears within a tick or is not going to clear at all. */
const CONFIG_READ_ATTEMPTS = 3;

/** Between those attempts. Long enough for a backend still coming up to
 *  finish, short enough that the app's first paint does not wait on it. */
const CONFIG_RETRY_MS = 150;

/**
 * The app's configuration, or the factory defaults, or null — in that order of
 * preference, and never a second spelling of what a default IS.
 *
 * `config` is what the optimizer's settings base, the enemy presets and the
 * nav's optional pages are all built from, so falling through to `null` aims
 * every one of them at the SHIPPED fallbacks: someone whose configured target
 * is a Spirit boss silently optimizes against the stock Squishy, and the
 * Sellfile page disappears from the nav. That is the honest outcome only when
 * there is genuinely nothing to read.
 *
 * So a failed read is retried, and a read that keeps failing falls back to
 * `default_config` — a SECOND command, over the same bridge, which is worth
 * asking because the two fail for different reasons: `get_config` touches a
 * mutex the rest of the app also holds, `default_config` touches nothing.
 * Neither is a hand-written default: `Config::default()` is the one source of
 * what a default is (`shared/app-consts.json` feeds it the ports), and a
 * literal here would be a second copy of it that drifts on the first change —
 * and could not carry the resolved paths at all.
 *
 * Returning null means BOTH failed, which is the bridge being gone. The caller
 * settles anyway rather than leave every gated surface loading forever.
 */
async function readConfig(): Promise<AppConfig | null> {
  for (let attempt = 0; attempt < CONFIG_READ_ATTEMPTS; attempt++) {
    try {
      return await api.getConfig();
    } catch (e) {
      if (attempt === CONFIG_READ_ATTEMPTS - 1) console.warn("get_config failed", e);
      else await sleep(CONFIG_RETRY_MS);
    }
  }
  try {
    return await api.defaultConfig();
  } catch (e) {
    console.warn("default_config failed; running on the shipped fallbacks", e);
    return null;
  }
}

/** Reads one resource map now and every `RESOURCE_POLL_MS`, keeping the
 *  last answer while a read fails; returns the stop. */
function pollResources(
  read: () => Promise<ResourceMap>,
  keep: (update: (prev: ResourceMap | null) => ResourceMap | null) => void,
  what: string,
): () => void {
  let alive = true;
  const probe = async () => {
    try {
      const next = await read();
      if (alive) keep((prev) => keepIfSame(prev, next));
    } catch (err) {
      // Console only: the raw rejection is the evidence a developer wants.
      // eslint-disable-next-line no-restricted-syntax -- see the line above
      console.warn(`${what} failed: ${String(err)}`);
    }
  };
  void probe();
  const timer = setInterval(probe, RESOURCE_POLL_MS);
  return () => {
    alive = false;
    clearInterval(timer);
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [health, setHealth] = useState<BridgeHealth | null>(null);
  const [sfcFeed, setSfcFeed] = useState<SfcFeed | null>(null);
  // The app-bar switches. Session state on purpose —
  // see `bridgePaused` on AppState for why neither is persisted.
  const [bridgePaused, setBridgePaused] = useState(false);
  const [creatorPaused, setCreatorPaused] = useState(false);
  const [account, setAccount] = useState<AccountView | null>(null);
  const [resources, setResources] = useState<ResourceMap | null>(null);
  const [resourceIds, setResourceIds] = useState<ResourceMap | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [configSettled, setConfigSettled] = useState(false);
  const [dev, setDev] = useState(false);
  // Kept with its owning account so a switch cannot show the previous
  // account's tasks while the new read is in flight (see the gate below).
  const [accounts, setAccounts] = useState<StoreAccountRow[]>([]);
  // What the USER picked in the header switcher (null = never picked, or the
  // live account moved on since). The account actually viewed is derived from
  // this and the live game account below — the live one wins, because the app
  // views the account the game runs.
  const [pickedAccount, setPickedAccount] = useState<string | null>(null);
  // The live account at the time of the pick: when the game switches accounts,
  // this no longer matches and the stale pick is dropped automatically.
  const [pickedAgainst, setPickedAgainst] = useState<string | null>(null);
  // The account viewed when the app last closed. Read once at mount (a
  // localStorage read during render would be an impure render).
  const [lastUsedAccount] = useState(() => lastAccount.get());
  const [openedFor] = useState(windowAccount);

  const online = health?.state === "online";

  // Stored accounts (index.db). Read once at startup and after each sync.
  const refreshAccounts = useCallback(async () => {
    try {
      const next = await api.storeAccounts();
      setAccounts((prev) => keepIfSame(prev, next));
    } catch {
      // store unavailable — the switcher simply stays empty
    }
  }, []);

  useEffect(() => {
    // Not a synchronous setState: refreshAccounts is async and its setAccounts
    // runs after the await. Fetching on mount is what an effect is for, so the
    // compiler's cascading-render warning does not apply here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshAccounts();
    // Corpus-served lookups, loaded once before any surface renders them:
    // localized faction names + per-set ignore-DEF grants.
    void loadFactionLabels();
    void loadIgnoreDefSets();
    void loadBlessingSkills();
    void loadRelicSkills();
  }, [refreshAccounts]);

  const liveSocialId = online ? (account?.social_id ?? null) : null;

  // The viewed account, derived rather than stored (so nothing has to be
  // reset when its inputs change):
  //   1. the user's pick, retired only by an in-game switch to a DIFFERENT
  //      account;
  //   2. otherwise the live game account;
  //   3. offline, the LAST USED one, falling back
  //      to the most recently synced.
  //
  // Only a live id that NAMES another account retires the pick. `liveSocialId`
  // null means "not known" — the bridge is offline — which is not an in-game
  // switch; treating it as a mismatch retired the pick on every dropout and
  // every reconnect blip, so the view snapped back to the live account on its
  // own, and together with the background sync that re-pointed it (see `sync`)
  // the other stored accounts could not be used at all while the bridge was up.
  //
  // KNOWN GAP: a pick made BLIND (the bridge was down, so `pickedAgainst` is
  // null) has no id to compare against, so it compares true for the rest of
  // the session — a later in-game account switch cannot retire it, and only a
  // fresh pick or an app restart moves the view. Closing it needs a latch
  // ("the first live id seen after a blind pick"), which is neither derived
  // state nor a ref that may be read during render; the honest fix is to
  // record the pick's baseline where the pick is made, once the bridge can
  // report one. Left as is deliberately: the wrong direction here is the one
  // the user reported (a pick that would not stick at all).
  const pickIsCurrent =
    pickedAccount != null &&
    (liveSocialId == null || pickedAgainst == null || pickedAgainst === liveSocialId);
  const storedFallback = openedFor
    ? openedFor
    : lastUsedAccount && accounts.some((r) => r.account_id === lastUsedAccount)
      ? lastUsedAccount
      : (accounts[0]?.account_id ?? null);
  const viewAccount = pickIsCurrent ? pickedAccount : (liveSocialId ?? storedFallback);

  const setViewAccount = useCallback(
    (accountId: string) => {
      setPickedAccount(accountId);
      setPickedAgainst(liveSocialId);
    },
    [liveSocialId],
  );

  const [syncEpoch, setSyncEpoch] = useState(0);
  const reloadStore = useCallback(async () => {
    await refreshAccounts();
    setSyncEpoch((n) => n + 1);
  }, [refreshAccounts]);

  const forgetAccount = useCallback(
    async (id: string) => {
      await api.storeDeleteAccount(id);
      const next = accounts.find((a) => a.account_id !== id);
      if (viewAccount === id && next) setViewAccount(next.account_id);
      await reloadStore();
    },
    [accounts, viewAccount, setViewAccount, reloadStore],
  );

  // Counts the games this window was moved to: what still reads the one before
  // must not report on the one after.
  const [gameEpoch, setGameEpoch] = useState(0);
  const gameEpochRef = useRef(0);
  // Another game's port: what was read of the one before is not its.
  const port = health?.state === "online" ? health.port : null;
  const [readPort, setReadPort] = useState(port);
  if (online && port !== readPort) {
    setReadPort(port);
    setAccount(null);
    setResources(null);
    setResourceIds(null);
  }

  // Remember the viewed account across app starts.
  useEffect(() => {
    if (viewAccount && isMainWindow()) lastAccount.set(viewAccount);
  }, [viewAccount]);

  // App-wide store sync (moved out of the Optimizer:
  // ONE Sync, living with the account in the header).
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sellfileEpoch, setSellfileEpoch] = useState(0);
  // Listened for at APP level so a push always lands, whatever page is up.
  const sfcSelection = useSfcSelectionFeed(creatorPaused, viewAccount);
  // The Gear screen owns Mirror's machinery; the app owns only the fact
  // that it is on, which is what decides whether that screen stays mounted.
  const [mirrorOn, setMirrorOn] = useState(false);
  /** A sync of the game shown is running. */
  const syncingRef = useRef(false);
  // The stamp of the last sync that wrote: the account list moves only then.
  const lastSyncMsRef = useRef(-1);

  /** `quiet` = a background refresh (the live poll): it updates the data but
   *  drives no spinner and reports no error, because the user did not ask for
   *  it and a blinking header every 15 s is noise. The menu's Sync stays
   *  loud. */
  const sync = useCallback(
    async (quiet = false) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      const game = gameEpochRef.current;
      if (!quiet) {
        setSyncing(true);
        setSyncError(null);
      }
      try {
        const report = await api.storeSync(quiet);
        // Most polls read nothing (an unchanged stamp, or 0 for one deferred
        // by a fight), and the list cannot have moved: asking for it anyway
        // was a backend call every 3 s for the same rows.
        const wrote = report.last_sync_ms !== 0 && report.last_sync_ms !== lastSyncMsRef.current;
        if (!quiet || report.changed || wrote) {
          if (report.last_sync_ms !== 0) lastSyncMsRef.current = report.last_sync_ms;
          await refreshAccounts();
        }
        // A BACKGROUND tick never moves the user's view. The poll below runs
        // on an interval and on every window focus/visibility change, so
        // pointing the app at the live account here retired the user's pick
        // within seconds of it being made — while the bridge was up, the other
        // stored accounts could not be looked at at all.
        // A user-driven Sync still follows the account it just
        // read: pressing Sync IS asking for the live game's account.
        if (!quiet && game === gameEpochRef.current) setViewAccount(report.account_id);
        // Only when the store actually moved. The poll runs every 3 s and the
        // backend pays a real bulk read every ~10 s on a quiet account (silver
        // spend buys one), so an unconditional bump meant the Champions/Gear
        // screens re-fetched and re-decoded a large dump three times a
        // minute for identical data. A user-driven
        // Sync still reloads regardless — pressing it and seeing nothing at
        // all happen reads as broken.
        if (report.changed || !quiet) setSyncEpoch((n) => n + 1);
      } catch (e) {
        // A failed background tick is not the user's problem — the next one
        // recovers, and the header keeps whatever it last showed.
        if (!quiet && game === gameEpochRef.current)
          setSyncError(t("appState.syncFailed", { error: uiMsgFromError(t, e) }));
      } finally {
        // One of the game shown before says nothing about this one's.
        if (game === gameEpochRef.current) {
          syncingRef.current = false;
          if (!quiet) setSyncing(false);
        }
      }
    },
    // `setViewAccount` closes over the live account it records a pick
    // against, so a stale copy here would tag the pick with the wrong one.
    [refreshAccounts, setViewAccount, t],
  );

  // AUTO sync — still NOT timer-based: once when a
  // live game account is first seen this session (app start, and again after
  // an in-game account switch).
  // The live poll's holds (see `holdLiveSync` in AppState). A ref: the
  // poll's tick reads it, nothing renders from it.
  // COUNTED per key, not a set of them. A set makes the contract above true
  // only for holders that spell DIFFERENT keys: two holders of one key mean
  // the first release deletes it while the second is still working, and the
  // sync it fires is the very main-thread read both were parked to avoid.
  // One key with two holders is the normal case, not a corner — an equip
  // dialog opened from the queue's own rail runs beside the queue's
  // auto-equip, and both hold "equip".
  const liveHoldsRef = useRef<Map<string, number>>(new Map());
  const holdLiveSync = useCallback(
    (key: string, held: boolean) => {
      const holds = liveHoldsRef.current;
      const before = holds.size;
      const depth = holds.get(key) ?? 0;
      // A release without a matching hold is ignored rather than counted
      // negative: a `finally` that runs twice must not owe the next holder a
      // release it never took.
      if (held) holds.set(key, depth + 1);
      else if (depth > 1) holds.set(key, depth - 1);
      else holds.delete(key);
      if (before > 0 && holds.size === 0) void sync(true);
    },
    [sync],
  );

  const showAccount = useCallback(async (id: string) => {
    const where = await api.accountShow(id, changesGame() || liveHoldsRef.current.size > 0);
    if (where === "other_window") return where;
    setPickedAccount(id);
    setPickedAgainst(id);
    // Offline until the other game answers, so every page reads it afresh. A
    // pause was the other game's.
    setHealth(null);
    setBridgePaused(false);
    gameEpochRef.current += 1;
    setGameEpoch(gameEpochRef.current);
    // The other game's sync goes on by itself; this one's may start.
    syncingRef.current = false;
    setSyncing(false);
    return where;
  }, []);

  const autoSyncedRef = useRef<Set<string>>(new Set());
  const lastFocusSyncRef = useRef(0);
  useEffect(() => {
    if (!liveSocialId || bridgePaused || syncingRef.current) return;
    if (autoSyncedRef.current.has(liveSocialId)) return;
    autoSyncedRef.current.add(liveSocialId);
    lastFocusSyncRef.current = Date.now();
    void sync();
    // The pause is a dep so a park spanning the game's account switch does
    // not silently BURN that account's one auto-sync: parked, the id is never
    // marked as synced, so resuming still takes it.
  }, [liveSocialId, sync, bridgePaused]);

  // …plus a POLL while the game is live (levelled an
  // item, waited 30 s, nothing). Refocus alone was the wrong trigger twice
  // over: the webview's `focus` only fires when the app window is actually
  // CLICKED, so watching the app on a second monitor — or alt-tabbing back —
  // never synced at all. There is no push channel from the game, so the
  // honest answer is to ask.
  //
  // Affordable only because the sync is incremental: unchanged champions keep
  // their stored stat sheets, so a quiet tick is the two bulk reads and
  // nothing else — measured on a large
  // account: 4.1 s bulk, 14 ms capture (nothing captured anew), 0.4 s
  // write. /artifacts is the whole cost (3 s inside the game) which is why
  // the interval is a poll, not a hammer.
  useEffect(() => {
    if (!liveSocialId || bridgePaused) return;
    let alive = true;
    const tick = () => {
      if (!alive || syncingRef.current || liveHoldsRef.current.size > 0) return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < FOCUS_SYNC_MIN_MS) return;
      lastFocusSyncRef.current = now;
      void sync(true);
    };
    const timer = setInterval(tick, LIVE_SYNC_POLL_MS);
    // Coming back to the app is still the best moment to be current — take it
    // whenever the OS says so (Tauri's window focus fires on alt-tab, unlike
    // the webview's), and when the webview becomes visible again.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    const unfocus = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) tick();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      void unfocus.then((f) => f());
    };
    // Parked, the whole listener set goes with the interval: a window focus
    // or a tab becoming visible must not sync either, or the one gesture that
    // most reliably follows "pause and go do something else" would defeat it.
  }, [liveSocialId, sync, bridgePaused]);

  // The creator's feed. Probed when the settings that drive it change, not
  // polled like the bridge: the feed follows `sfc.serve` / `ports.sfc` live
  // (the save command rebinds before it returns), and nothing else moves it
  // while this window is open.
  const feedOn = config?.sfc.serve;
  const feedPort = config?.ports.sfc;
  useEffect(() => {
    let alive = true;
    void api
      .sfcFeed()
      .then((f) => alive && setSfcFeed(f))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [feedOn, feedPort]);

  // Bridge health poll. Parked, it does not merely skip a tick: the interval
  // is torn down entirely, so a parked bridge costs the game nothing at all.
  // `health` is deliberately left standing rather than cleared — see
  // `bridgePaused` on AppState.
  useEffect(() => {
    if (bridgePaused) return;
    let alive = true;
    const probe = async () => {
      try {
        const next = await api.bridgeHealth();
        if (alive) setHealth((prev) => keepIfSame(prev, next));
      } catch {
        // The invoke itself failed, which the user experiences as the same
        // thing the backend reports when the probe comes back empty: the
        // bridge is not answering. Same message, so the screen does not
        // change its wording on which layer noticed.
        if (alive) setHealth({ state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } });
      }
    };
    void probe();
    const timer = setInterval(probe, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // The pause is the ONLY dep: the poll no longer builds a sentence, so
    // nothing in it depends on the language. It used to list `t`, which tore
    // the interval down and fired an extra probe on every language change.
    // Naming the pause here is what makes resuming probe IMMEDIATELY rather
    // than after one more interval — the effect re-runs and `probe()` leads.
    // `gameEpoch` does the same for the game the window was just moved to.
  }, [bridgePaused, gameEpoch]);

  // Account (once per online transition) + resources (slow poll).
  // Going offline does not clear these here: `account`/`resources` are read
  // through the offline gate below, so the stale values are already invisible
  // and a synchronous reset would only cost an extra render pass.
  useEffect(() => {
    if (!online || bridgePaused) return;
    let alive = true;
    api
      .accountView()
      .then((a) => alive && setAccount(a))
      // Console only: the raw rejection is the evidence a developer wants.
      // eslint-disable-next-line no-restricted-syntax -- see the line above
      .catch((err) => console.warn(`account read failed: ${String(err)}`));
    const stopPoll = pollResources(api.resourceSnapshot, setResources, "resource snapshot");
    return () => {
      alive = false;
      stopPoll();
    };
  }, [online, bridgePaused, port]);

  // The same resources by the game's ids, for the nav rail alone: a poll of
  // its own, so a failing read never freezes the run prices' figures above,
  // and resting while the rail is turned off — nobody else reads it.
  const railResources = config?.nav.resources === true;
  useEffect(() => {
    if (!online || bridgePaused || !railResources) return;
    return pollResources(api.resourceIds, setResourceIds, "resource ids read");
  }, [online, bridgePaused, railResources, port]);

  // Config, dev flag, initial runner status — once.
  useEffect(() => {
    let alive = true;
    void readConfig().then((c) => {
      if (!alive) return;
      // Settled either way: whoever waits for the defaults is released even
      // when there is nothing to give them, or the surfaces gated on it never
      // load at all. `config` stays null only if BOTH reads failed.
      if (c) {
        takeModuleSettings(c.ext);
        setConfig(c);
      }
      setConfigSettled(true);
    });
    api
      .isDevBuild()
      .then(setDev)
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // The vault + roster land mid-sync, well before the stat capture finishes —
  // bumping the epoch HERE is what makes a gear or level change appear as
  // soon as it has been read rather than at the end of the sync.
  // The epoch bumps again on completion for the stat sheets.
  useEffect(() => {
    const un = listenHere(SYNC_BULK_READY_EVENT, () => setSyncEpoch((n) => n + 1));
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // A new sellfile from SellfileCreator: the verdicts are re-read, and
  // nothing else moves.
  useEffect(() => {
    const un = listen(SFC_SELLFILE_EVENT, () => setSellfileEpoch((n) => n + 1));
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // Another window saved the settings (this one's own saves come by too).
  useEffect(() => {
    const un = listen(CONFIG_SAVED_EVENT, () => {
      void api.getConfig().then(
        (now) => {
          takeModuleSettings(now.ext);
          setConfig((prev) => keepIfSame(prev, now));
        },
        // Unread: this window keeps its copy, and a save merges anyway.
        () => {},
      );
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // One save at a time, each over what is stored by then: the chat window and
  // the backend write the config too (`mergeConfig`).
  const savingRef = useRef<Promise<unknown>>(Promise.resolve());
  const saveConfig = useCallback((next: AppConfig) => {
    const was = configRef.current;
    const save = savingRef.current.then(async () => {
      const now = was && (await api.getConfig().catch(() => null));
      const doc = now ? mergeConfig(next, was, now) : next;
      await api.saveConfig(doc);
      takeModuleSettings(doc.ext);
      // Another game folder holds other pictures.
      if (doc.paths.game_dir !== was?.paths.game_dir) await loadGameArt();
      setConfig(doc);
    });
    savingRef.current = save.catch(() => {});
    return save;
  }, []);

  // A team run outlives the page that started it (Test jumps to the battle
  // board), so it lives here. The loop reads its armed flag from a ref and the
  // wake resolver ends a pending poll immediately on Stop.
  const [battleRun, setBattleRun] = useState<BattleRun | null>(null);
  const runArmedRef = useRef(false);
  /** "Stop after this one": read between battles, and while waiting for a
   *  picker — never mid-fight, which `runArmedRef` alone decides. */
  const runFinishRef = useRef(false);
  /** STOP was pressed, and how: the run's own exit gets out of the battle in
   *  the game, so the give-up never races the loop's accept or re-entry. */
  const runStopRef = useRef<{ closeGame?: boolean } | null>(null);
  const runTimerRef = useRef<number | null>(null);
  const runWakeRef = useRef<(() => void) | null>(null);
  // The loop reads the ref; the screens read the state.
  const runPausedRef = useRef(false);
  const [battleRunPaused, setBattleRunPaused] = useState(false);
  /** When the last battle a run started was pressed (ms; 0: none yet). Kept
   *  over every run, a farm's, a routine's and the Battle page's alike: the
   *  time between battles goes from one start to the next, whichever run
   *  makes them. */
  const lastStartMsRef = useRef(0);
  /** The config as the run loop reads it, at each start. */
  const configRef = useRef<AppConfig | null>(null);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  const battleRunRef = useRef<BattleRun | null>(null);
  useEffect(() => {
    battleRunRef.current = battleRun;
  }, [battleRun]);
  const battleRunNow = useCallback(() => battleRunRef.current, []);
  const pauseBattleRun = useCallback((on: boolean) => {
    runPausedRef.current = on;
    setBattleRunPaused(on);
    // Resume hands the battle back to the run: a drive armed while it was
    // held stops.
    if (!on) stopDrive();
    // Lifted: the turn is played now, not at the end of the poll.
    if (!on) runWakeRef.current?.();
  }, []);

  const stopBattleRun = useCallback((how?: { closeGame?: boolean }) => {
    runStopRef.current = how ?? {};
    runArmedRef.current = false;
    runPausedRef.current = false;
    setBattleRunPaused(false);
    stopDrive();
    playAheadStore.stopRun();
    // Every search on the copies ends at its next move — BEST deciding a
    // turn and the search for better moves too, not only a pre-play ask.
    void api.shadowStop().catch(() => {});
    if (runTimerRef.current != null) window.clearTimeout(runTimerRef.current);
    runWakeRef.current?.();
    runWakeRef.current = null;
  }, []);
  // "Play the best so far": read by the try's guard, cleared for each try.
  const searchCutRef = useRef(false);
  const playBestSoFar = useCallback(() => {
    searchCutRef.current = true;
  }, []);
  const finishBattleRun = useCallback(() => {
    runFinishRef.current = true;
    // A run parked on a wait (the picker, the game's own fight) wakes to read
    // the flag rather than sleeping out its poll.
    runWakeRef.current?.();
  }, []);

  /**
   * PLAY. Where the game is decides the first step: in a fight already —
   * any place, any champions — the run JOINS it and drives the champions the
   * team names; otherwise the team's place is opened (the dungeon
   * region, the named clan boss, the arena), the run waits for a champion
   * picker, fields the team on it and starts. Picking the stage number in
   * the game's list is still the user's tap (BACKLOG). Then every allied
   * turn is decided by the plan and checked against the aim's during lane;
   * at the end the aim's at-end lane may retry, within the retry budget, in
   * which case the whole flow runs again.
   *
   * The squad goes in as hero ids (`StartBattle(Int32[])`) rather than
   * through the picker's cursor commands: the cursor takes whatever it lands
   * on and cannot aim at a named champion.
   *
   * Live arena is the one fight this cannot start — it is a phase machine
   * (pick → ban → lead → start) that no other fight has. See `docs/BACKLOG.md`.
   */
  const startBattleRun = useCallback(
    async (fieldedTeam: FieldedTeam, options: RunOptions = ONE_BATTLE): Promise<BattleRun> => {
      // ONE RUN AT A TIME: a second start would take over the refs the
      // first one is still reading.
      if (runArmedRef.current) throw new Error(t("battleRun.busy"));
      // An edit noted before this run (a team edited elsewhere since) is no
      // edit of it: the run starts on the team it was handed.
      editedPlans.delete(fieldedTeam.id);
      // The team as it plays NOW: its plan as last edited, its battle goal the run's.
      // Everything a try reads of the plan — the turn played, the play-ahead
      // that judges it, the move looked up in that play-ahead — reads this.
      // Best move drives with the lone BEST step in place of the plan, Auto
      // with pre-play with the step that hands the battle to the game's
      // Auto (`teamDrivenBy`); `how` is set below, before the first call.
      const teamNow = (): FieldedTeam =>
        teamDrivenBy(how, { ...fieldedTeam, ...editedPlans.get(fieldedTeam.id) });
      let fielded = "";
      let attempt = 1;
      let battle = 1;
      const results: BattleRecord[] = [];
      const startedMs = Date.now();
      let endedMs: number | null = null;
      let endReason: BattleRun["endReason"] = null;
      let limit: RunLimit | null = null;
      let cost: PlaceCost | null = null;
      /** A normal battle's price, read only where Super Raid is asked. */
      let costOne: PlaceCost | null = null;
      let unaccepted = false;
      let decisions: Decisions = {};
      let done = false;
      let last = "";
      // Drive's run is played by hand between Drive's presses, plan or none.
      const how: FightHow = options.pauseOnStart
        ? { ...options.how, way: "plan", prePlay: "off" }
        : options.how;
      // What this run pre-plays with (`runPrePlay`): off where it cannot.
      const prePlay = options.pauseOnStart ? "off" : runPrePlay(how, fieldedTeam);
      // The switches asked for (`switchesOf`: Auto with pre-play starts with
      // the Auto box off); `sw` is the next battle's — the last battle of a
      // run with no count drops Super Raid where only a normal one fits
      // (`payNext`).
      const want = options.pauseOnStart
        ? switchesOfWay("plan", how.superRaid)
        : switchesOf(how, fieldedTeam);
      let sw = want;
      // Where a retry or the next battle is fought: the team's place, or
      // the place of a battle the run joined.
      let place = fieldedTeam.place;
      const driven = options.pauseOnStart || runDrives(how, fieldedTeam);
      // A play-ahead battle: the guard below judges the battle from each of
      // our turns, and a give-up of its own is retried whatever the at-end
      // lane would say of a fight given up (a give-up is a loss on the
      // result screen, and the point was to try again).
      let aheadGaveUp: boolean;
      // What the Record card's Now line, its tries and its log read.
      let step: RunStep | null = null;
      let stepSinceMs = Date.now();
      let tries: TryStat[] = [];
      let lastTry: TryEnd | null = null;
      // The trials of this try: what its play-ahead said the battle would get
      // done, and what the turn loop last read as actually done. A try's
      // number is the first where there is one — a try given up on turn one
      // has done nothing of its own, and the point of the row is to compare
      // what the tries were WORTH.
      let trialsNow: number | null;
      let trialsSaid: number | null;
      // What the turn loop kept of this try's fight — its boards and its
      // trials as last read — for the at-end lane to judge it on.
      let fightBoards: BattleSnapshot[];
      let fightTrials: TrialState | null;
      // This try played found moves; a move of ours was played; the trial
      // panel its play-ahead ended on.
      let foundLine: boolean;
      let searchSaid: SearchNote | null;
      let moved: boolean;
      let trialsSaidState: TrialState | null;
      // HOW THIS TRY WAS GIVEN UP, set only where a give-up LANDED: a refused
      // one plays on, and the battle's own result is the battle goal's to judge.
      let landedGiveUp: string | null;
      // NO TURN OF OURS IS PLAYED UNTIL A PLAY-AHEAD HAS SAID THE BATTLE GOAL IS
      // WITHIN REACH. A play-ahead that came back
      // with no verdict — no second engine yet, a play-ahead that broke off —
      // used to let the turn be played and ask again on the next, so a
      // battle could be several turns in before it was judged at all, and a
      // try then given up had been played for nothing. The turn is HELD
      // instead (a manual fight waits for its input as long as it takes) and
      // the play-ahead asked again; a try that can never be judged ends the
      // run, said out loud, rather than being played blind.
      let cleared = false;
      let holds = 0;
      let playedBlind = false;
      // Where this try's play-ahead said the battle would end, and when the
      // try began — a try given up early has no length or time of its own
      // worth averaging, so the card reads these.
      let turnsSaid: number | null;
      // The damage this try's play-ahead said the battle would deal.
      let damageSaid: number | null;
      // What gave this try up, where something did.
      let gaveUpBy: TryCause | null;
      // The play-ahead's two steps of the battle goal: what would give the
      // battle up early (a during rule, the plan's GIVE UP skill priority; null =
      // it played to the end), and the at-end rule that answered its result
      // (null = the lane's Otherwise or the result itself).
      let earlySaid: TryCause | null;
      let atEndSaid: string | null;
      // What those rules' conditions read where the play-ahead ended.
      let readsSaid: CondReads | null;
      // WHEN THIS TRY BEGAN, on the wall clock: what its duration is measured
      // from, and nothing else.
      let tryStartedMs: number | undefined;
      // THE FIGHT THIS TRY OWNS, as a stamp screens compare a recorded fight
      // against (`makeAheadGuard`'s `since`, the Battle page's play-ahead).
      // Usually the same instant as `tryStartedMs`, but 0 — "any fight is
      // this one's" — for a fight that was already running when the run
      // joined it: it began before any stamp of ours. Kept APART from the
      // clock above, because a 0 there made a try's duration read as the
      // whole of the epoch on the Record card.
      let trySince: number | undefined;
      // The play-ahead's last word on this try, and the turn being played —
      // what a give-up is explained with.
      let aheadSaid: string | null = null;
      let turnNow: number | null = null;
      let damageNow: number | undefined;
      // The turns this try PLAYED, and when: the pace of a battle is
      // measured over its latest ones (`recentPaceFrom`), never from the
      // play-ahead's wait before the first.
      let paceMarks: PaceMark[] = [];
      const playing = (turn: number, auto?: boolean): RunStep => {
        const playingFrom = recentPaceFrom(paceMarks, turn, Date.now());
        return {
          k: "playing",
          turn,
          damage: damageNow,
          end: turnsSaid,
          from: playingFrom,
          ...(auto && { auto }),
        };
      };
      // What the run last published — what it resolves with once it ends.
      let final!: BattleRun;
      const publish = (m: string) => {
        last = m;
        final = {
          teamId: fieldedTeam.id,
          team: fieldedTeam,
          note: fielded && m ? t("battleRun.noteWith", { fielded, message: m }) : m || fielded,
          attempt,
          decisions,
          done,
          options,
          battle,
          results: [...results],
          startedMs,
          endedMs,
          endReason,
          limit,
          cost,
          unaccepted,
          step: done ? null : step,
          tryStartedMs: trySince ?? null,
          tries,
          lastTry,
        };
        setBattleRun(final);
      };
      const note = (m: string) => publish(m);
      /** The run moves on to `next` — what the Record card's mark shows. */
      const at = (next: RunStep) => {
        // Where a battle run's time goes, phase by phase, at every place
        // (long waits between battles). Dev only.
        if (next.k !== step?.k) {
          const now = Date.now();
          devLog(`[battle run] ${step?.k ?? "begin"} → ${next.k}: ${now - stepSinceMs} ms`);
          stepSinceMs = now;
        }
        step = next;
        publish(last);
      };
      /** A NEW TRY BEGINS NOW: both stamps at once, so the clock a try is
       *  timed by and the label its fight is found by can never be set one
       *  without the other. */
      const beginTry = () => {
        tryStartedMs = Date.now();
        trySince = tryStartedMs;
      };
      const pressRestart = async () =>
        api.restartPlace(place!, sw).then(
          (r) => ({ ...r, said: uiMsg(t, r.detail), unreachable: false }),
          (e: unknown) => ({
            started: false,
            blocked: false,
            said: uiMsgFromError(t, e),
            unreachable: uiMsgOfError(e)?.key === BACKEND_MSG.BRIDGE_UNREACHABLE,
          }),
        );
      /** Waits for the bridge to answer again; false when it stays silent
       *  past `REENTER_OUTAGE_MS` or the run is stopped meanwhile. */
      const bridgeBack = async () => {
        for (const until = Date.now() + REENTER_OUTAGE_MS; Date.now() < until;) {
          if (!runArmedRef.current) return false;
          const h = await api.bridgeHealth().catch(() => null);
          if (h?.state === "online") return true;
          await sleep(REENTER_POLL_MS);
        }
        return false;
      };
      /** A battle on screen within `REENTER_HUD_MS` of the bridge's return. */
      const battleAppears = async () => {
        for (const until = Date.now() + REENTER_HUD_MS; Date.now() < until;) {
          if (!runArmedRef.current) return false;
          if (await battleOnScreen()) return true;
          await sleep(REENTER_POLL_MS);
        }
        return false;
      };
      /** RE-ENTERS the place and starts a new try. What the write path DID
       *  (or refused) is said out loud: a retry that silently re-entered
       *  nothing is the one failure this path exists to end. True = blocked,
       *  the run ends. */
      const reenter = async () => {
        beginTry();
        // A team built against nowhere played the picker it found open: there
        // is no place to enter again.
        if (place == null) {
          note(t("battleRun.noPlace"));
          return true;
        }
        let pressedMs = Date.now();
        let r = await pressRestart();
        // The game stops answering for a few seconds while a fight loads: a
        // restart that failed on that is waited out, not the end of the run
        // (docs/battle-runs.md, "A short outage"). The press may have gone
        // through before the silence — a battle on screen once the bridge is
        // back is that restart; none, and it is pressed again.
        for (let outage = 0; r.unreachable && outage < REENTER_OUTAGE_RETRIES; outage++) {
          if (!(await bridgeBack())) break;
          if (await battleAppears()) {
            r = { started: true, blocked: false, said: r.said, unreachable: false };
          } else {
            pressedMs = Date.now();
            r = await pressRestart();
          }
        }
        restarted = r.started;
        if (r.started) {
          lastStartMsRef.current = pressedMs;
          options.onStart?.();
        }
        note(t("battleRun.reentered", { detail: r.said }));
        return r.blocked ?? false;
      };
      // The recording gets the same two facts the run holds. Fire-and-forget:
      // a tag that fails must never take the fight down with it, and the
      // next turn resends the whole map anyway.
      //
      // A tag only lands once the recorder has OPENED the fight, and the team
      // is fielded a beat before that — so the first one retries briefly rather
      // than writing onto the fight before this one (which is how an at-end
      // retry used to erase the decisions of the fight it had just finished).
      // A plan that names nobody makes no decisions at all, so this is the only
      // chance that fight has to remember who fought it.
      const tag = () => {
        void (async () => {
          for (let i = 0; i < TAG_TRIES; i++) {
            if (!runArmedRef.current) return;
            const landed = await api
              .recorderTag(fieldedTeam.id, decisions, options.farmRunId ?? null)
              .catch(() => true);
            if (landed) return;
            // Its OWN timer, never the run's `wait` — that one parks the loop's
            // wake resolver, and a tag retry resolving it would step the run.
            await sleep(TAG_RETRY_MS);
          }
        })();
      };
      const wait = (ms: number) =>
        new Promise<void>((resolve) => {
          runWakeRef.current = resolve;
          runTimerRef.current = window.setTimeout(resolve, ms);
        });
      /** Waits for the battle HUD to come up, then to go away again — the
       *  whole of a fight the GAME plays (auto battle): nothing to drive,
       *  only the end to wait for. A quick battle has no HUD: it is over
       *  once its RESULT SCREEN is up — at once in a dungeon, but the Demon
       *  Lord's plays an overlay on its own timers first, and a leg that
       *  moved on after one poll left it running. Its result is whatever
       *  the recorder saw, usually nothing.
       *  PAUSE HANDS AN AUTO BATTLE OVER: Auto is
       *  turned off once, and Resume turns it back on. A quick battle has
       *  nothing to hand over and plays on. */
      const waitForGame = async (): Promise<RunEnd> => {
        let seenOpen = false;
        let handedOver = false;
        const from = Date.now();
        const until = from + (sw.quick ? QUICK_RESULT_WAIT_MS : HUD_WAIT_MS);
        const quiet = silence();
        const stall = stallWatch(from);
        let turns = -1;
        let turnsReadAt = 0;
        for (;;) {
          if (!runArmedRef.current) return "stopped";
          // A read that did not get through is a freeze, not an ending
          // (`LOST_MS`): wait it out.
          const on = await battleOnScreenRead(quiet);
          if (on === null) {
            if (quiet.failed()) return "lost";
            await wait(GAME_POLL_MS);
            continue;
          }
          if (on) {
            seenOpen = true;
            // The game's own turn-cap pause waits for Continue — in a quick
            // battle too. Only that pause is pressed, never a player's own,
            // and never while the user paused the run.
            if (!runPausedRef.current)
              await api.battleResumeTurnLimit().then(
                (pressed) => pressed && console.info("[battle] turn-limit pause: Continue pressed"),
                () => {},
              );
            // No progress (turns, screen) for `STALL_MS`: stalled.
            const now = Date.now();
            if (now - turnsReadAt >= STALL_TURNS_READ_MS) {
              turnsReadAt = now;
              turns = await api.battleHudInput().then(
                (h) => h.turns,
                () => turns,
              );
            }
            if (runPausedRef.current) stall.reset(now);
            else if (stall.seen(`${on}:${turns}`, now)) {
              console.info("[battle] game-played fight stalled: no progress, ending as failed");
              return "stalled";
            }
            if (!sw.quick)
              handedOver = await handAutoOver(runPausedRef.current, handedOver, (e) =>
                note(uiMsgFromError(t, e)),
              );
          } else if (seenOpen) return "battleOver";
          // The beat first: the screen a fight-again press just left may
          // still be closing.
          else if (
            sw.quick &&
            Date.now() - from >= QUICK_SETTLE_MS &&
            (await api.battleResultUp().catch(() => false))
          )
            return "battleOver";
          // A quick battle whose result never showed is still counted, as
          // before; a fight that never showed its HUD is not.
          else if (Date.now() > until) return sw.quick ? "battleOver" : "neverStarted";
          await wait(GAME_POLL_MS);
        }
      };
      /** After auto-climb the game starts the next stage by itself: wait
       *  for its HUD rather than opening the place over it. */
      const waitForNextStage = async () => {
        const until = Date.now() + HUD_WAIT_MS;
        while (runArmedRef.current && !runFinishRef.current && Date.now() < until) {
          if (await battleOnScreen()) return;
          await wait(GAME_POLL_MS);
        }
      };
      /** PAUSE HOLDS HERE AND NOW: before anything
       *  the run would press in the game — open, start, accept, fight again —
       *  it waits while paused. The play-ahead may go on thinking; the game
       *  is not touched. False when the run was stopped meanwhile. */
      const held = async (): Promise<boolean> => {
        while (runPausedRef.current && runArmedRef.current) await wait(GAME_POLL_MS);
        return runArmedRef.current;
      };
      /** THE TIME BETWEEN BATTLES (Settings), from the last start to this
       *  one: asked before every start the run presses — the first, a retry
       *  and every next battle alike. False = Stop or Finish came during the
       *  wait: nothing more is started. */
      const keepGap = async (): Promise<boolean> => {
        // Within the Settings field's bound, for a hand-edited config too.
        const secs = Math.min(
          MAX_BATTLE_GAP_SECONDS,
          configRef.current?.battles?.gap_seconds ?? DEFAULT_BATTLE_GAP_SECONDS,
        );
        let said = false;
        for (;;) {
          if (!runArmedRef.current || runFinishRef.current) return false;
          const left = gapLeftMs(secs, lastStartMsRef.current, Date.now());
          if (left <= 0) return true;
          if (!said) at({ k: "gap" });
          said = true;
          await wait(Math.min(left, GAME_POLL_MS));
        }
      };
      runArmedRef.current = true;
      runFinishRef.current = false;
      runStopRef.current = null;
      runPausedRef.current = options.paused === true;
      setBattleRunPaused(options.paused === true);
      // The first battle may be fielded on the picker the user already has
      // open; every later one opens the place itself.
      let usePicker = options.useHere;
      // The run RE-ENTERED the place and started this fight itself — so a
      // HUD found open at the top of the loop is its own, not one it joined.
      let restarted = false;
      /** THE PRICE CHECK before every start the run makes — the first, a
       *  retry and every next battle alike (`payNext`). A re-entry starts the
       *  battle itself, so a check at the top of the loop alone let the last
       *  battle start short of energy into the game's refill window.
       *  False = the run ends here, out of something. */
      // A crypt's key is no property of the resources object: it is read by
      // the game's id, and only this crypt's (`placeCryptKey`).
      const cryptKey = placeCryptKey(fieldedTeam.place);
      const canPay = async (): Promise<boolean> => {
        const [props, live, ids] = await Promise.all([
          api.resourceSnapshot().catch(() => null),
          api.pickerPrice().catch(() => null),
          cryptKey ? api.resourceIds().catch(() => null) : null,
        ]);
        const have =
          props && cryptKey && ids ? { ...props, [cryptKey]: ids[cryptKey] ?? 0 } : props;
        const next = payNext({
          cost,
          costOne,
          live,
          have,
          superRaid: want.superRaid,
          box: placeSwitches(place).superRaid,
          untilOut: options.times === 0,
          raid: gameSurface.price.superRaidFactor,
        });
        sw = { ...want, superRaid: next.superRaid };
        if (!next.short || !have) return true;
        const out = {
          resource: next.short.resource,
          need: next.short.amount,
          have: have[next.short.resource] ?? 0,
        };
        limit = { k: "outOf", ...out };
        endReason = "limit";
        note(t("battleRun.outOf", { ...out, resource: resourceLabel(out.resource) }));
        return false;
      };
      publish(t("battleRun.starting"));
      try {
        // WHAT A BATTLE HERE COSTS, read once: the card says it, and every
        // try that would pay is checked against it first.
        if (hasPlace(fieldedTeam.place)) {
          cost = await api.placeCost(fieldedTeam.place, sw).catch(() => null);
          if (sw.superRaid)
            costOne = await api
              .placeCost(fieldedTeam.place, { ...sw, superRaid: false })
              .catch(() => null);
          publish(last);
        }
        // A background run in the way asks first (src/battleGate.ts); no
        // answer in time, and the run ends without starting anything.
        try {
          await clearBackgroundRun(t, fieldedTeam.place, () => !runArmedRef.current, usePicker);
        } catch (e) {
          note(uiMsgFromError(t, e));
          endReason = "failed";
        }
        run: for (;;) {
          if (endReason === "failed") break run;
          // Stopped while the last step ran: nothing more is opened or started.
          if (!runArmedRef.current) {
            endReason = "you";
            break run;
          }
          decisions = {};
          // Where is the game? Not in a fight → open the place and wait for
          // the picker the team is fielded on.
          const onScreen = await battleOnScreen();
          if (!onScreen && !usePicker && hasPlace(fieldedTeam.place)) {
            if (!(await held())) {
              endReason = "you";
              break run;
            }
            at({ k: "opening" });
            // A result screen a Stop left up is left first, inside `openPlace`; any
            // other unaccepted result makes it refuse.
            const opened = await api.openPlace(fieldedTeam.place);
            note(t("battleRun.opened", { detail: uiMsg(t, opened) }));
            const until = Date.now() + PICKER_WAIT_MS;
            while (runArmedRef.current && !runFinishRef.current && Date.now() < until) {
              if (await api.pickerOpen().catch(() => false)) break;
              await wait(PICKER_POLL_MS);
            }
            if (!runArmedRef.current || runFinishRef.current) {
              endReason = "you";
              break run;
            }
          }
          usePicker = false;
          // Said in the app's words before the backend is asked: a run that
          // cannot field anybody ends here, with what to do about it.
          if (!onScreen && !(await api.pickerOpen().catch(() => false))) {
            note(t("battleRun.noPicker"));
            endReason = "failed";
            break run;
          }
          // WILL THE STAGE TAKE THIS MANY? Never sent when not: the game's
          // modal is what made Stop look dead.
          const tooMany = await pickerTooMany(t, fieldedTeam.place, fieldedTeam.slots.length);
          if (tooMany) {
            note(tooMany);
            endReason = "failed";
            break run;
          }
          // CAN THIS TRY BE PAID FOR? Asked here, with the picker up, so the
          // price is the game's own for THIS battle (first win or later) —
          // and asked before the game is, so running out is a limit the run
          // names rather than the game's refill window. A fight already
          // running was paid for when it began.
          // The time between battles first: a price read before a wait of
          // minutes is stale by the start.
          if (!onScreen && !(await keepGap())) {
            endReason = "you";
            break run;
          }
          if (!onScreen && !(await canPay())) break run;
          if (!(await held())) {
            endReason = "you";
            break run;
          }
          at({ k: "starting", n: fieldedTeam.slots.length });
          aheadSaid = null;
          turnNow = null;
          damageNow = undefined;
          paceMarks = [];
          trialsNow = null;
          trialsSaid = null;
          fightBoards = [];
          fightTrials = null;
          foundLine = false;
          searchSaid = null as SearchNote | null;
          moved = false;
          trialsSaidState = null;
          landedGiveUp = null;
          turnsSaid = null;
          damageSaid = null;
          gaveUpBy = null;
          earlySaid = null;
          atEndSaid = null;
          readsSaid = null;
          // WHEN THIS TRY BEGAN — what tells its fight from the one before it
          // (`makeAheadGuard`'s `since`, the Battle page's play-ahead). A try
          // restarted from the result screen is stamped where the restart was
          // PRESSED (below): its fight is up seconds before the loop comes
          // round to here, and a stamp taken here would call it an old one.
          if (!restarted) beginTry();
          cleared = false;
          holds = 0;
          // A BATTLE ALREADY RUNNING is joined only when this team's
          // champions are the ones fighting it: the plan names them, and on
          // anybody else's board every step reads as broken.
          let joined: BattleSnapshot | null = null;
          if (onScreen && !restarted) {
            joined = await api.battleState().catch(() => null);
            const ours = joined?.teams.find((tm) => tm.is_player)?.units ?? [];
            if (
              !teamOnBoard(
                fieldedTeam.slots,
                ours.map((u) => u.type_id),
              )
            ) {
              // Somebody else's battle: asked to give it up first
              // (src/battleGate.ts), else the run fails. Given up, the
              // team's own place is opened as on any start.
              try {
                await clearLiveBattle(t);
              } catch (e) {
                note(uiMsgFromError(t, e));
                endReason = "failed";
                break run;
              }
              usePicker = false;
              continue run;
            }
          }
          // A team bigger than its field is a POOL:
          // the whole team goes in rank order and the picker's first five it
          // lets in are fielded — a stage's rule or a draw keeps the rest out.
          // Not in the arenas, whose pool is picked by their own rules.
          const pool = isPool(
            fieldedTeam.place,
            fieldedTeam.slots.length + fieldedTeam.bench.length,
          );
          // The team's Saved Teams back on the picker the open just reset.
          if (!onScreen && options.presets?.length)
            await api.pickerSelectPresets([...options.presets]).catch(() => null);
          const pressedMs = Date.now();
          const report = await api.testBattle(
            slotTriples(pool ? [...fieldedTeam.slots, ...fieldedTeam.bench] : fieldedTeam.slots),
            sw,
            pool ? fieldedTeam.slots.length : undefined,
          );
          // A joined battle is fought again WHERE IT IS, not at the team's
          // own place.
          const joinedAt = joined?.setup ? placeOfStageId(joined.setup.stage_id) : null;
          if (report.joinedRunningFight && joinedAt) place = joinedAt;
          // A battle this press started is where the next gap counts from.
          if (!report.joinedRunningFight) {
            lastStartMsRef.current = pressedMs;
            options.onStart?.();
          }
          // A fight that was ALREADY running when the run joined it began
          // before any stamp of ours: it is this try's by definition. The
          // LABEL gives way, never the clock — the try is still timed from
          // where the run picked it up.
          if (report.joinedRunningFight && !restarted) trySince = 0;
          // The missing-copies tail is a WHOLE key rather than a fragment
          // glued on: a translator needs the clause, not the parenthesis.
          const n = report.heroIds.length;
          const missing = report.missing.join(t("battleRun.missingJoin"));
          fielded = report.joinedRunningFight
            ? t(restarted ? "battleRun.fightingAgain" : "battleRun.joinedInProgress")
            : report.missing.length
              ? t("battleRun.fightingMissing", { n, missing })
              : t("battleRun.fighting", { n });
          note("");
          if (options.pauseOnStart && battle === 1 && attempt === 1) {
            runPausedRef.current = true;
            setBattleRunPaused(true);
          }
          // The team is tagged as soon as it is fielded, not at the first
          // decision: a plan that names nobody makes no decisions at all, and
          // that fight must still know who fought it.
          tag();
          // The play-ahead guard is the TRY's, like its boards: made once
          // here, so a battle rejoined below keeps the verdict it already had.
          const team = teamQuestion(teamNow());
          aheadGaveUp = false;
          searchCutRef.current = false;
          const guard =
            driven && prePlay !== "off"
              ? makeAheadGuard({
                  ...team,
                  armed: () => runArmedRef.current,
                  since: trySince ?? Date.now(),
                  // The wait the first turn of a try spends: said, or it
                  // reads as a hang.
                  onAsk: () => at({ k: "ahead", damage: damageNow }),
                  search: searchOf(how, fieldedTeam),
                  slots: fieldedTeam.slots,
                  cut: () => searchCutRef.current,
                  onSearch: (progress) => at({ k: "searching", ...progress }),
                })
              : null;
          let end: RunEnd;
          let gaveUp: string | null;
          let outcome: Awaited<ReturnType<typeof lastOutcome>>;
          // ONE TRY, played until its battle has really ended: a battle the
          // game says is still on is played on HERE, never from the run's
          // top, so the try keeps its boards, trials, stamps and guard, and
          // nothing opens the place over a running battle.
          fight: for (;;) {
            if (!driven) {
              // The game plays this one — or the user, by hand: the plan is
              // not used, only the end is waited for.
              if (!sw.quick) note(t("battleRun.waitingForGame"));
              at({ k: "gamePlays" });
              end = await waitForGame();
            } else {
              // The battle scene takes a few seconds to load, and silence there
              // reads as a stalled run.
              if (!report.joinedRunningFight) note(t("battleRun.waitingToStart"));
              at({ k: "waitingStart" });
              end = await runTurns({
                armed: () => runArmedRef.current,
                paused: () => runPausedRef.current,
                planFor: (actor, snap) =>
                  options.planFor ? options.planFor(actor, snap) : teamPlanOf(teamNow()),
                // The held play-ahead's move while it still stands — the
                // battle that was judged is the battle played. Looked up by
                // the plan PLAYED, so an edit is never overruled by a
                // play-ahead of the plan as it was.
                playedAhead: (unit, snap) => playedAheadTurn(fieldedTeam.id, teamNow(), unit, snap),
                aim: fieldedTeam,
                t: teamT(t, fieldedTeam),
                liveArena: fieldedTeam.place?.t === "liveArena",
                series: fieldedTeam.place?.t === "arena3x3",
                timeline: fightBoards,
                onTrials: (trials) => {
                  trialsNow = trials.done;
                  fightTrials = trials;
                },
                onTurn: (turn, damage, auto) => {
                  turnNow = turn;
                  damageNow = damage;
                  // A turn of ours came up while the run said "giving up": that
                  // give-up was refused, and the battle plays on. Under the
                  // game's Auto the row follows the fight all the same.
                  if (!guard || auto || (step as RunStep | null)?.k === "givingUp")
                    at(playing(turn, auto));
                },
                onBattleGoalGaveUp: (rule, id) => {
                  gaveUpBy = { k: "rule", id };
                  landedGiveUp = rule;
                  at({ k: "givingUp", why: rule });
                },
                onPlanGaveUp: (id) => {
                  gaveUpBy = id ? { k: "skillPriority", id } : null;
                  landedGiveUp = t("decision.planGiveUp");
                },
                beforeTurn: guard
                  ? async () => {
                      if (!guard) return { giveUp: false };
                      const v = await guard();
                      // STOPPED while it asked: the cut-short answer is no
                      // verdict to count, and the run ends as the user's.
                      if (!runArmedRef.current) return { giveUp: false, hold: true };
                      if (v.battleGoal)
                        aheadSaid = battleGoalWord(
                          teamT(t, fieldedTeam),
                          fieldedTeam,
                          v.battleGoal,
                        ).detail;
                      // A whole sentence of its own after the goal's word.
                      if (v.skipped && aheadSaid)
                        aheadSaid =
                          v.skipped.k === "early"
                            ? t("battleRun.searchSkippedEarly", {
                                said: aheadSaid,
                                turn: v.skipped.turn,
                                notBefore: v.skipped.notBefore,
                              })
                            : t("battleRun.searchSkippedRule", { said: aheadSaid });
                      if (v.trials != null) trialsSaid = v.trials;
                      if (v.trialState) trialsSaidState = v.trialState;
                      if (v.line) foundLine = true;
                      if (v.search) searchSaid = v.search;
                      if (v.endTurn != null) turnsSaid = v.endTurn;
                      if (v.damage != null) damageSaid = v.damage;
                      // One verdict's steps and reads, kept together.
                      const steps = v.battleGoal ? goalSteps(v.battleGoal) : null;
                      if (steps) {
                        earlySaid = steps.early;
                        atEndSaid = steps.atEnd;
                        readsSaid = v.reads ?? null;
                      }
                      if (v.giveUp) {
                        // What GAVE it up — the during rule or the GIVE UP skill priority —
                        // before the at-end rule that judged it; a give-up on
                        // the at-end lane's word alone is that rule's.
                        const atEnd = v.battleGoal?.ruleId;
                        gaveUpBy =
                          steps?.early ?? (atEnd ? { k: "rule", id: atEnd } : { k: "none" });
                        note(t("battleRun.aheadBattleGoal"));
                        at({ k: "givingUp", why: aheadSaid ?? t("battleRun.aheadBattleGoal") });
                        return { giveUp: true };
                      }
                      // A found line that is not given up is played, goal
                      // met or not ("Play the best so far").
                      if (v.battleGoal?.met === true || v.line) cleared = true;
                      // The recorder has not opened this fight yet: nothing was
                      // asked, so nothing failed — hold, and come round again.
                      if (v.notReady) return { giveUp: false, hold: true };
                      if (!cleared) {
                        holds += 1;
                        if (holds >= AHEAD_HOLD_TRIES) {
                          // Never judged: stop here rather than play blind.
                          playedBlind = true;
                          runArmedRef.current = false;
                        }
                        return { giveUp: false, hold: true };
                      }
                      if (turnNow != null) at(playing(turnNow));
                      return { giveUp: false };
                    }
                  : undefined,
                // Only a give-up that LANDED is retried: a refused one plays
                // on, and that battle's own result is the battle goal's to judge.
                onGuardGaveUp: () => {
                  aheadGaveUp = true;
                  landedGiveUp = aheadSaid ?? t("battleRun.aheadBattleGoal");
                },
                onDecision: (turn, decision) => {
                  decisions = { ...decisions, [turn]: decision };
                  moved = true;
                  // The plan's own GIVE UP skill priority is a give-up too: the try ends
                  // early, and the Record card counts it so.
                  if (decision.kind === "planGiveUp" && decision.fired)
                    at({ k: "givingUp", why: t("decision.planGiveUp") });
                  publish(last);
                  tag();
                },
                log: note,
                wait,
              });
            }
            if (playedBlind) {
              note(t("battleRun.aheadNoVerdict"));
              endReason = "failed";
              break run;
            }
            if (end === "neverStarted") {
              note(t("battleRun.neverStarted"));
              endReason = "failed";
              break run;
            }
            // The game stopped answering mid-battle: nothing is known about
            // the battle, so nothing is judged, accepted or started.
            if (end === "stalled") {
              note(t("battleRun.stalled", { minutes: STALL_MS / 60_000 }));
              endReason = "failed";
              break run;
            }
            if (end === "lost") {
              note(t("battleRun.gameSilent", silentFor));
              endReason = "failed";
              break run;
            }
            if (end !== "battleOver") {
              endReason = "you";
              break run;
            }
            // A quick battle leaves no recording, so the usage record would
            // never see it: counted here, the team the picker fielded.
            if (sw.quick)
              void api
                .usageRecordUnrecorded(report.heroIds, placeStageId(place), 1)
                .catch(() => null);
            // How the try ended: given up only where the give-up LANDED — a
            // refused one played on to a result of its own.
            // (Read through a widened copy: it is set inside callbacks, which
            // the compiler cannot see from here.)
            gaveUp = landedGiveUp as string | null;
            at({ k: "waitingResult" });
            // The result: the battle goal's at-end lane decides, within the budget.
            // Asked again while it is unknown, briefly: the verdict arrives
            // with the result screen, a beat after the HUD closes.
            const fightRead = { timeline: fightBoards, trials: fightTrials };
            outcome = await lastOutcome(fightRead);
            // NOT cut short by Finish: Finish accepts only a MET battle goal, so its
            // verdict is exactly what is being waited for here.
            for (let i = 1; i < OUTCOME_TRIES && outcome?.won == null && runArmedRef.current; i++) {
              await wait(OUTCOME_RETRY_MS);
              outcome = await lastOutcome(fightRead);
            }
            // ONLY AN ENDED BATTLE IS JUDGED: the game answering that the SAME
            // battle is still on — at or past the last turn the loop saw, so
            // never the next battle of a Tag Team series or an auto-climb, which
            // start over at turn 1 — with no result screen, means the end above
            // was not one. Nothing is judged, counted or accepted, and the
            // same try plays on (a battle still
            // running was "accepted").
            const lastTurn = fightBoards[fightBoards.length - 1]?.current_turn;
            const stillOn =
              runArmedRef.current && lastTurn != null
                ? await api.battleState().catch(() => null)
                : null;
            if (
              stillOn?.in_battle &&
              stillOn.current_turn >= lastTurn! &&
              !(await api.battleResultUp().catch(() => false))
            ) {
              note(t("battleRun.stillOn"));
              continue fight;
            }
            break fight;
          }
          // A BOSS IS NEVER KILLED: the Clan Boss, the
          // Hydra and the Chimera end with our side down or out of turns, so
          // the board's "lost" says nothing. Only the score judges them —
          // the battle goal below, when there is one.
          const bossFight = fieldedTeam.place?.t === "clanBoss";
          if (bossFight && outcome) outcome = { ...outcome, won: null };
          // STOPPED while the result came in: nothing is accepted and nothing
          // re-entered — the stop leaves the result screen as it promised.
          if (!runArmedRef.current) {
            endReason = "you";
            break run;
          }
          // A battle given up is a battle LOST, whatever the screen read: no
          // side was wiped, so the board alone calls it unknown — and with no
          // at-end rule an unknown is accepted.
          if (gaveUp != null && outcome)
            outcome = {
              ...outcome,
              won: false,
              input: {
                ...outcome.input,
                fight: outcome.input.fight && { ...outcome.input.fight, outcome: "lost" },
              },
            };
          // A GIVE-UP IS JUDGED LIKE ANY ENDING: a
          // during rule or the plan's GIVE UP skill priority leaves a result — a Hydra
          // fight given up has dealt its damage — and the at-end lane judges
          // it. Only the play-ahead's give-up is retried outright: it gives
          // up only where it already found the answer would be a retry.
          // With no at-end rule the battle goal is a win, so a loss is missed.
          const atEndTrace =
            !aheadGaveUp && outcome
              ? evaluateRules(fieldedTeam.battleGoal.atEnd, outcome.input, fieldedTeam.named)
              : null;
          const firedAtEnd = atEndTrace?.fired ?? null;
          // A result the at-end lane cannot read is never judged by it: a
          // give-up with no result, or — where the lane has a rule — no
          // result at all, or no trials for a goal that reads them. Retried,
          // never accepted (that spends the key): the lane's Otherwise is
          // the answer for a result its rules did not match, not for one
          // nobody read ("Otherwise → accept" took
          // a battle whose trials were never read).
          const trialsUnread =
            outcome != null &&
            outcome.input.fight?.trials == null &&
            goalAimOf(fieldedTeam.battleGoal, fieldedTeam.named) === "trials";
          const unread =
            (gaveUp != null && !outcome) ||
            (atEndSpeaks(fieldedTeam.battleGoal.atEnd) && (!outcome || trialsUnread));
          // THE ANSWER (`atEndVerdict`): the rule that held, else the lane's
          // Otherwise, else won-or-lost — a give-up was made a loss above, so
          // with no battle goal it is retried there; with no at-end rule a
          // result nobody can read is accepted as the game left it.
          const verdict =
            aheadGaveUp || unread
              ? "retry"
              : (atEndVerdict(fieldedTeam.battleGoal, firedAtEnd, outcome?.won ?? null) ??
                "accept");
          // HOW THIS TRY ENDED, for the Record card: given up before its end,
          // or played out — and then retried by a rule, or kept.
          tries = [
            ...tries,
            {
              gaveUp: gaveUp != null,
              ahead: aheadGaveUp,
              // THE BATTLE TURN THE BATTLE ENDS ON — for a try given up by its
              // play-ahead that is the turn the play-ahead found (where the
              // battle goal's rule fires, or the fight ends), never the turn the run
              // happened to be standing on when it let go: that is the first
              // or second of every try and says nothing.
              // Given up by a rule live, it is that turn — the
              // move-list row `turnNow` names.
              turn: gaveUp != null ? (turnsSaid ?? turnNow) : (outcome?.turns ?? null),
              // Played out or given up live, the battle's own count is the
              // truth; given up by its play-ahead, the battle was cut before
              // the end that play-ahead found, so its numbers are the try's.
              trials: aheadGaveUp ? (trialsSaid ?? trialsNow) : (trialsNow ?? trialsSaid),
              turns: aheadGaveUp ? turnsSaid : (outcome?.turns ?? turnsSaid),
              damage: aheadGaveUp ? damageSaid : (outcome?.damage ?? damageSaid),
              by:
                gaveUp != null
                  ? gaveUpBy
                  : unread
                    ? { k: "unread" }
                    : firedAtEnd
                      ? { k: "rule", id: firedAtEnd.id }
                      : outcome
                        ? { k: "none" }
                        : null,
              ms: Date.now() - (tryStartedMs ?? Date.now()),
              endedMs: Date.now(),
              found: foundLine,
              ...(searchSaid && { search: searchSaid }),
              // The game's Auto plays without a move of ours: only a try its
              // play-ahead gave up first was never played.
              playedTo: moved || !aheadGaveUp ? (outcome?.turns ?? turnNow) : null,
              answer: verdict,
              answerRule: aheadGaveUp ? atEndSaid : (firedAtEnd?.id ?? null),
              early: gaveUp == null ? null : aheadGaveUp ? earlySaid : gaveUpBy,
              reads: aheadGaveUp ? readsSaid : atEndTrace ? condReads(atEndTrace) : null,
              trialState: aheadGaveUp
                ? (trialsSaidState ?? fightTrials)
                : (fightTrials ?? trialsSaidState),
            },
          ];
          if (gaveUp != null) {
            // The play-ahead's own words already name its turn; a rule that
            // fired live is given the battle turn it fired on.
            lastTry = {
              k: "gaveUp",
              turn: turnsSaid != null ? null : turnNow,
              why: gaveUp,
            };
          } else {
            lastTry =
              verdict === "retry" && firedAtEnd
                ? {
                    k: "retried",
                    why: ruleSummary(teamT(t, fieldedTeam), firedAtEnd, fieldedTeam.named),
                  }
                : { k: "playedOut", turns: outcome?.turns ?? null };
          }
          const result = t(
            outcome?.won === true
              ? "battleRun.won"
              : outcome?.won === false
                ? "battleRun.lost"
                : "battleRun.fightOver",
          );
          // "retry at most N times": N retries, so N + 1 tries.
          const budget = fieldedTeam.battleGoal.retry.max;
          const retried = attempt - 1;
          const retriesLeft = budget == null || retried < budget;
          // FINISH (the user's "this battle, then stop") retries nothing.
          const finishing = runFinishRef.current;
          if (verdict === "retry" && retriesLeft && !finishing) {
            if (!(await keepGap()) || !(await held())) {
              endReason = "you";
              break run;
            }
            attempt += 1;
            fielded = "";
            note(t("battleRun.retrying", { result, n: attempt }));
            at({ k: "reentering", tryN: attempt });
            if (!(await canPay())) break run;
            // RE-ENTER rather than just loop. The result screen is still up
            // when a fight ends and navigation happens behind it, so simply
            // reopening the place left the previous fight's dialog on screen
            // and the run waiting for a picker that never came — which is what
            // made an at-end retry look like it did nothing. `restart_place`
            // closes the finish dialog and drives region → stage → start.
            // A mode it has no driver for reports `started: false`, and then
            // the loop's own open-and-wait is still the right path: the user
            // taps the stage, exactly as on the first attempt.
            // No way back in, and opening the place over the result screen is
            // what the game refuses with a re-log: the run ends here instead.
            if (await reenter()) {
              endReason = "failed";
              break run;
            }
            continue;
          }
          // THE BATTLE IS OVER, and the battle goal says what becomes of it
          // (docs/battle-runs.md): STOP PLAYING never accepts, and anything
          // else does. A retry wanted with none left falls to the budget's
          // own "then"; one wanted while FINISHING means the battle goal was not met,
          // and Finish accepts only a met battle goal.
          const retriesUsed = verdict === "retry";
          const stopHere =
            verdict === "stopQueue" ||
            (retriesUsed && (finishing || fieldedTeam.battleGoal.retry.then === "stopQueue"));
          if (stopHere) {
            // Left on screen: at a place charged on accept, its key is kept.
            unaccepted = cost?.charged === "accept";
          } else {
            // ACCEPT means the game counts it — at the Hydra and the Chimera
            // that is "Save result", which spends the key; a place paid at
            // the start has nothing to press. Finish still accepts a met
            // battle goal: the battle's own verdict is carried out first.
            if (!(await held())) {
              endReason = "you";
              break run;
            }
            at({ k: "accepting" });
            await api.acceptResult();
          }
          // A battle counts once the battle goal is done with it — a retried fight
          // is the same battle tried again, not a loss and a win.
          // A boss fight is won or lost by its battle goal alone; with none, unknown.
          const won = bossFight
            ? atEndSpeaks(fieldedTeam.battleGoal.atEnd)
              ? verdictMeets(verdict)
              : null
            : outcome?.won;
          results.push({
            result: won === true ? "won" : won === false ? "lost" : "unknown",
            turns: outcome?.turns ?? null,
            ms: outcome?.ms ?? null,
            endedMs: Date.now(),
            // The answer judged the battle; with no battle goal, a loss is a retry.
            missed: retriesUsed,
            multiplier: outcome?.multiplier ?? null,
          });
          const heard = await options.onBattle?.(results[results.length - 1]!);
          let streak = 0;
          for (let i = results.length - 1; i >= 0 && results[i]!.missed; i--) streak += 1;
          const missedOut = options.stopAfterMisses > 0 && streak >= options.stopAfterMisses;
          const lastOne = heard === "end" || (options.times > 0 && battle >= options.times);
          if (stopHere || missedOut || finishing || lastOne) {
            if (verdict === "stopQueue") {
              endReason = "limit";
              limit = { k: "goalStop" };
            } else if (stopHere && finishing) {
              endReason = "you";
            } else if (stopHere) {
              endReason = "limit";
              limit = { k: "retriesUsed", n: retried };
            } else if (missedOut) {
              endReason = "limit";
              limit = { k: "misses", n: streak };
            } else {
              endReason = finishing ? "you" : "done";
            }
            note(
              limit?.k === "goalStop"
                ? t("battleRun.stopped", { result })
                : limit?.k === "retriesUsed"
                  ? t("battleRun.budgetSpent", { result, n: retried })
                  : limit?.k === "misses"
                    ? t("battleRun.stoppedMisses", { n: streak })
                    : endReason === "you"
                      ? t("battleRun.stoppedByYou")
                      : result,
            );
            break run;
          }
          battle += 1;
          attempt = 1;
          fielded = "";
          note(
            options.times > 0
              ? t("battleRun.nextBattle", { result, n: battle, total: options.times })
              : t("battleRun.nextBattleOpen", { result, n: battle }),
          );
          if (sw.climb) {
            // The game starts the next stage itself after a win; the loop's
            // own HUD check then joins it. After a loss the climb has stopped
            // and the place is re-entered like any other battle.
            if (results[results.length - 1]?.result === "won") {
              await waitForNextStage();
              continue;
            }
          }
          if (!(await keepGap()) || !(await held())) {
            endReason = "you";
            break run;
          }
          // The Now line leaves the gap's wait: the place is entered again.
          at({ k: "opening" });
          if (!(await canPay())) break run;
          if (await reenter()) {
            endReason = "failed";
            break run;
          }
        }
      } catch (e) {
        note(uiMsgFromError(t, e));
        endReason = "failed";
      } finally {
        runArmedRef.current = false;
        // OUT OF THE BATTLE, in the game — only now that the loop has let go,
        // so nothing of its own is pressed at the same time. What it cost is
        // said on the Record card: kept where nothing was accepted.
        // (Widened: Stop sets the ref from outside, which the compiler cannot see.)
        const how = runStopRef.current as { closeGame?: boolean } | null;
        runStopRef.current = null;
        if (how) {
          try {
            const left = await leaveBattle(how.closeGame);
            if (left) unaccepted = cost?.charged === "accept";
          } catch (e) {
            last = t("battleRun.stopFailed", { detail: uiMsgFromError(t, e) });
          }
        }
        done = true;
        endedMs = Date.now();
        devLog(
          `[battle run] ${(step as RunStep | null)?.k ?? "begin"} → end: ${endedMs - stepSinceMs} ms`,
        );
        publish(last);
      }
      return final;
    },
    [t],
  );

  const app: AppState = useMemo(
    () => ({
      health,
      sfcFeed,
      online,
      // Offline has no account and no resources — gated here rather than
      // cleared by the poll effect, so the last read stays in state and
      // reappears intact when the bridge comes back.
      account: online ? account : null,
      resources: online ? resources : null,
      resourceIds: online ? resourceIds : null,
      config,
      configSettled,
      saveConfig,
      dev,
      liveAccount: liveSocialId,
      accounts,
      viewAccount,
      setViewAccount,
      showAccount,
      reloadStore,
      forgetAccount,
      sync,
      syncing,
      syncError,
      syncEpoch,
      sellfileEpoch,
      sfcSelection,
      bridgePaused,
      setBridgePaused,
      creatorPaused,
      setCreatorPaused,
      mirrorOn,
      setMirrorOn,
      holdLiveSync,
      startBattleRun,
      stopBattleRun,
      battleRunNow,
      pauseBattleRun,
      finishBattleRun,
      playBestSoFar,
    }),
    [
      health,
      sfcFeed,
      online,
      account,
      resources,
      resourceIds,
      config,
      configSettled,
      saveConfig,
      dev,
      liveSocialId,
      accounts,
      viewAccount,
      setViewAccount,
      showAccount,
      reloadStore,
      forgetAccount,
      sync,
      syncing,
      syncError,
      syncEpoch,
      sellfileEpoch,
      sfcSelection,
      bridgePaused,
      setBridgePaused,
      creatorPaused,
      setCreatorPaused,
      mirrorOn,
      setMirrorOn,
      holdLiveSync,
      startBattleRun,
      stopBattleRun,
      battleRunNow,
      pauseBattleRun,
      finishBattleRun,
      playBestSoFar,
    ],
  );
  const run = useMemo(() => ({ battleRun, battleRunPaused }), [battleRun, battleRunPaused]);
  return (
    <AppContext value={app}>
      <BattleRunContext value={run}>{children}</BattleRunContext>
    </AppContext>
  );
}
