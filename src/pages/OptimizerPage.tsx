// Optimizer page: header (champion · mode · reset · scope),
// nine tabs, and the sticky run rail. Everything account-specific loads from
// the per-account store (index.db) — the page works fully offline after one
// sync with the game running. Pool building and the search live in Rust
// (optimizer_run_account / optimizer_pool_preview); this page only sends the
// champion + its persisted settings and renders what comes back.

import { nameWithCopy } from "../copyMarks";
import { grouped } from "../i18n/locale";
import { useWindowShape } from "../responsive";
import { ChampSubmenuRow, ChampFace, LeadFlag } from "../champFaceParts";
import { memberSource, type FaceSource } from "../faceCard";
import { useHeroAuras } from "../champIdentity";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Divider from "@mui/material/Divider";
import ToggleButton from "@mui/material/ToggleButton";
import Typography from "@mui/material/Typography";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import {
  binAutoScroll,
  isBin,
  SORTABLE_COLLISION,
  lockedSensors,
  STRIP_AUTOSCROLL,
  usePointerSortable,
} from "../dnd";
import { CSS } from "@dnd-kit/utilities";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import ChangeCircleRounded from "@mui/icons-material/ChangeCircleRounded";
import AddRounded from "@mui/icons-material/AddRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import LayersRounded from "@mui/icons-material/LayersRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import LinkRounded from "@mui/icons-material/LinkRounded";
import LinkOffRounded from "@mui/icons-material/LinkOffRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import DriveFileRenameOutlineRounded from "@mui/icons-material/DriveFileRenameOutlineRounded";
import IconButton from "@mui/material/IconButton";
import { TOP_RARITY } from "../heroKind";
import { useApp } from "../state";
import {
  ValueMenuRow,
  RailOrBar,
  Card,
  FLEX_FILL,
  HeadBand,
  PHONE_GROWN,
  IconLabel,
  MenuRow,
  ROUNDED,
  PickMenu,
  PickMenuRow,
  RailLine,
  RailRow,
  SCROLL_COLUMN,
  COLUMNS_HOST,
  useKeptScroll,
  FILL_COLUMN_END,
  TipList,
  useConfirm,
  Explainer,
  subjectFrameSx,
  subjectOpenerSx,
  ColorDot,
  UNNAMED_TEXT,
  TruncatedText,
  ViewTabs,
  PageLoading,
  DropBin,
  DragGhost,
  CONFIG_NOTE_PLATE,
  LEAD_HANG,
  LEAD_HANG_ROOM,
  LockZone,
  TeamLockButton,
  markName,
  nameMarks,
  PanelReset,
  whenClock,
  whenDate,
  isMenuKey,
  type MenuAt,
  menuUnder,
  RowMenu,
  rowMenuProps,
} from "../components";
import { nodeShotBytes, shotCaption, ShotButton } from "../shotButton";
import { TeamNameDialog } from "../teamNameDialog";
import { CONTROLS, DRAG_HANDLE_CLASS, NO_VALUE, TABULAR, TOUCH_ATTR } from "../theme";
import {
  api,
  DEFAULT_UNNAMED_TEAMS_KEPT,
  type ChampionEffectRow,
  OPTIMIZER_DONE_EVENT,
  OPTIMIZER_TOP_EVENT,
  exportFileSlug,
  type HeroRow,
  type OptimizerRunResult,
  type Potentials,
  type SolverBuild,
  type OptimizerTop,
  type PoolPreview,
  type RosterChamp,
  type SkillDamageProfile,
  type SolverOutcome,
  type StoreDump,
  uiMsgFromError,
} from "../api";
import {
  heroCorpus,
  readStore,
  shareAccount,
  shareHeroes,
  useHeroLookup,
  withPendingWrites,
} from "../optimizer/useAccount";
import {
  ArtAvatar,
  ChampAvatar,
  FaceStrip,
  factionLabel,
  isRosterChamp,
  rosterShortName,
  type ArtFace,
} from "../rosterPicker";
import { fetchIcon } from "../icons";
import { CONFIG_NOTE_MS, NOTE_FADE_CSS, REDUCED_MOTION } from "../motion";
import { ChampTableDialog, ReplaceMemberDialog } from "../optimizer/champTable";
import { SubjectDialog } from "../optimizer/subjectDialog";
import {
  champIndex,
  type AccountData,
  type Tags,
  decodeAccount,
  decodeCapture,
  withCapture,
  PERCENT_AXES,
  scoreScale,
  mergeSettings,
  parsePresetExport,
  presetExport,
  presetPayload,
  panelPresetPayload,
  reorderPresets,
  sortPresets,
  topOrder,
  rosterRows,
  defaultSettingsFor,
  enemyDefaults,
  defaultDamage,
  defaultContext,
  usesDamage,
  defaultAdHocPlan,
  endTeamIfSolo,
  defaultTeamPlan,
  customTeamName,
  solverSettings,
  inputDigestSettings,
  inputsMovedSince,
  champDisplayName,
  champDisplayShortName,
  addTeamMembers,
  materializedTeamPlan,
  teamMemberIds,
  mergeTeamSettings,
  memberLinks,
  linksOnly,
  setMemberLink,
  seedSharedPool,
  sharedPoolOf,
  teamEditable,
  newTeam,
  absentChampion,
  absentFaceOf,
  isAbsentId,
  newTeamMember,
  planMembersFor,
  replaceTeamMember,
  teamMemberName,
  rosterRowOf,
  withPlanMemberReplaced,
  TEAM_MIN_MEMBERS,
  sweepUnnamedTeams,
  teamHoldsGear,
  withRecordedGear,
  withTeamMembers,
  withTeamName,
  teamMemberSettings,
  teamEditScope,
  resolvedContext,
  scoredProgress,
  scoresNothing,
  applySlice,
  CARD_SCOPES,
  layScenarioOnPlan,
  PANEL_SCOPES,
  SHARED_CARDS,
  SHARED_CARD_SCOPE,
  sliceOf,
  slicesOf,
  TAB_CARDS,
  tabSliceOf,
  settingsDiffer,
  slicesDiffer,
  type CardScope,
  type PanelPreset,
  type PanelScope,
  type PresetSlice,
  type OptimizerPreset,
  type OptimizerSettings,
  type RunProvenance,
  type SavedRun,
  type SharedCard,
  type Team,
  type TeamPlan,
  coreSlice,
  STAT_LABELS,
  pieceIndex,
  solverSheet,
  toSolverPiece,
  gearAsBuild,
  savedGearOfMember,
  savedGearBefore,
  type SavedGear,
  wornAnomTotals,
  type UiChampion,
  type Teams,
  withAutoTag,
  theorycraftActive,
  theorycraftSources,
  withoutTheorycraft,
  slotName,
} from "../optimizer/model";
import { sharedScenarioOf, teamScenarioSettings } from "../optimizer/teamScenario";
import { type AddToTeam, type ProtectGear, wornSetsIndexed } from "../optimizer/gearDetail";
import type { EquipSaveToTeam } from "../equipPlan";
import { onTagsSaved, saveTagsToStore } from "../optimizer/tagsSync";
import { onTeamsSaved, saveTeamsToStore } from "../optimizer/teamsSync";
import {
  CraftTabLabel,
  PoolTab,
  ResultsTab,
  ScenarioTab,
  scenarioCraft,
  type ScenarioCraft,
  SetsTab,
  SlotsTab,
  StatsTab,
} from "../optimizer/tabs";
import {
  applyArchivedEnemy,
  applyStagePick,
  setPlace,
  teamsWithKeptSquad,
} from "../optimizer/enemy";
import { foldArchivedEnemy, placeLabel, placeOfStageId } from "../fightPlace";
import { leaderAt, moveMember, teamLeader } from "../teamFight";
import { fieldSize, type FightPlace } from "../plans";
import { resolveWholeStage } from "../stagePicker";
import { ConfigBar, CopyCardsMenu, CopyMenu, PanelBar, savedLabel } from "../optimizer/configBar";
import {
  adoptOptimizerCfg,
  adoptOrphanSearch,
  adoptQueue,
  addGroup,
  builtAboveLabel,
  canCue,
  defaultGroupFor,
  entriesOf,
  queueWithDraft,
  removeEntry,
  subjectAfterRemove,
  entriesOfSubject,
  entryOfKindFor,
  groupName,
  newSingleEntry,
  newTeamEntry,
  reserveClashLabel,
  SOLO,
  type GroupId,
  type ReserveSubject,
  cueTeam,
  mergeRunResults,
  orphanSearchEnded,
  rankBuilds,
  queueBusy,
  queueSession,
  searchWatch,
  searchWatchHooks,
  entryChampions,
  queueMemberIds,
  useQueueEpoch,
  useQueueSelect,
  queueHasAlternatives,
  savedBeforeOf,
  dropSavedBefore,
  registerQueueCtx,
  memberRunSettings,
  takeLiveBounds,
  teamRelationWorld,
  type QueueCtx,
  type QueueEntry,
  type QueueTeam,
} from "../optimizer/queue";
import { memberPresent, relationKey, type RelationView } from "../optimizer/relations";
// A champion's cue is ONE door for every screen that offers one — the
// roster's menu goes through the same call (`cue.ts`).
import {
  cueChampion,
  publishHeroSettings,
  publishSettingsMap,
  settingsFor,
  type CueContext,
} from "../optimizer/cue";
import { QueueCard } from "../optimizer/queueRail";
import { TeamMode } from "../optimizer/teamMode";
import {
  historyEntryPayload,
  historyMetaOf,
  normalizeHistoryEntry,
  normalizeHistoryRow,
  TEAM_HISTORY_CHAMPION,
  type RunHistoryEntry,
  type RunHistoryRow,
} from "../optimizer/history";
import { HistoryButton } from "../optimizer/historyMenu";
import { type FightSeedPick } from "../optimizer/fightSeed";
import {
  RETRY_ATTEMPTS,
  RETRY_DELAY_MS,
  sleep,
  subjectOfLeadKey,
  nextFrame,
  useKeyedResult,
  useLastGoodFor,
  useSubjectDebounce,
} from "../uiSession";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { manualMark } from "../pageManual";
import { MenuIcon } from "../menuIcons";

const STRIP_BIN_AUTOSCROLL = binAutoScroll(STRIP_AUTOSCROLL);

/** The run a Results-tab digest key is about (`${account}:${champion}:${digest}|…`).
 *  The FIRST bar, not the last (`subjectOfEpochKey`): the epoch part carries
 *  settings JSON, which may hold one. Module-level, so the key reader stays
 *  stable. */
const runOfDigestKey = (key: string): string => key.slice(0, Math.max(0, key.indexOf("|")));

type TabId = "team" | "stats" | "scenario" | "sets" | "slots" | "pool" | "results";

/** The ids above, as a runtime guard — the stored `lastTab` is a plain
 *  string until something checks it. Kept beside the union so the two are
 *  edited in one place. */
const TAB_IDS: ReadonlySet<string> = new Set<TabId>([
  "team",
  "stats",
  "scenario",
  "sets",
  "slots",
  "pool",
  "results",
]);

/** A live run's best-so-far as the Results tab shows it (`OPTIMIZER_TOP_EVENT`). */
type LiveTop = {
  championId: number;
  outcome: SolverOutcome;
  settings: OptimizerSettings;
  currentDamage: number | null;
  currentScore: number | null;
  currentSetAxes: [number, number] | null;
  potentials: Potentials | null;
};

/** Session cache so the page survives sidebar switches without refetching. */
const session: {
  data: AccountData | null;
  /** The RAW dump `data` was decoded from, kept so a reload can ask the
   *  store for only the heavy families that changed (`knownOf`) — a
   *  sync-while-open used to refetch the whole ~25 MB vault every time. */
  dump: StoreDump | null;
  heroes: Map<number, HeroRow> | null;
  championId: number | null;
  /** Which team is on screen: null is the CUSTOM scratch below, the default
   *  subject. Picked on Team setup's Members card, session-kept like the
   *  champion pick, so the page reopens on the last team worked on (queueing
   *  a one-shot selects the team it autosaved). */
  teamId: string | null;
  /** The tab the NEXT mount opens on — the Teams page's Optimize lands on
   *  Team setup, the Champions page's jump on the champion tabs. Consumed
   *  once; an ordinary visit resumes `tab` below. */
  pendingTab: TabId | null;
  /** The tab this page was last on. Sidebar switches UNMOUNT the page, and
   *  without this every return landed on Stats — which read as "the optimizer
   *  forgot my team", because the team's name only
   *  lived on the Team setup tab you were no longer on. The team itself was
   *  never lost; the tab was. */
  tab: TabId;
  /** The CUSTOM scratch: a one-shot plan built without saving a team first.
   *  Session-held only — queueing it is what makes it durable (it autosaves
   *  as a real team, named by `customTeamName`), and Save as team is the
   *  same act with a hand-given name. */
  customPlan: TeamPlan;
  /** …and where the scratch fights (a stored team keeps its own place). */
  customPlace: FightPlace | null;
  /** Each champion's OWN settings — what single-champion mode edits, and the
   *  seed a team member's copy is taken from. A team's copy is NOT here: it
   *  lives on the team's plan (`TeamMemberPlan.settings`), because a team is
   *  a document rather than a view onto the roster. */
  settings: Map<number, OptimizerSettings>;
  /** The document React's `settings` state is a view of — her own entry above,
   *  or the shown team's copy of it. Identity, not a copy: `settingsOwner`
   *  asks "whose settings are these?" by comparing against this, and it must
   *  answer for both. */
  settingsDoc: OptimizerSettings | null;
  outcome: SolverOutcome | null;
  outcomeChampion: number | null;
  /** Current-gear expected damage of the last damage run (reference row). */
  currentDamage: number | null;
  /** Current-gear score of the last run (reference row). */
  currentScore: number | null;
  /** The worn sets' damage-taken cut and shield share [cut, shield] — the
   *  reference row's eHP adds them to her sheet. */
  currentSetAxes: [number, number] | null;
  /** The run's ghost-pass divisors — what `currentScore` is a fraction OF,
   *  kept so the reference row can be re-scored when her gear moves. Null on
   *  a reattach or a run stored before they were recorded: then the score
   *  stands as it was last measured, which is all it ever did. */
  potentials: Potentials | null;
  /** Settings snapshot of the RUN that produced `outcome` — Results renders
   *  its pieces through THIS run's theorycraft, immune to later edits.
   *  Null = unknown (reattach) — fall back to the live settings. */
  outcomeSettings: OptimizerSettings | null;
  /** True when the run behind `outcome` was stopped from the converged
   *  state (the green Finish button) — flips the Results note from the
   *  cancel warning to a calm "finished". Null = unknown (fresh run,
   *  completed run, or a webview-reload reattach). */
  stoppedConverged: boolean | null;
  /** An ORPHAN stack's progress (a webview reload dropped the run loop; the
   *  search kept going natively): what the done-event has merged so far, and
   *  which authored setup / grant variant the next result belongs to. The
   *  done-event fires once per `optimizer_run_account`, so a stack of N
   *  setups emits N of them — adopting each on its own replaced the setup
   *  before it, and a finished 3-setup run showed only the last one's builds.
   *  Queue-driven runs keep the same pair on
   *  `queueSession` instead. */
  stackMerged: OptimizerRunResult | null;
  stackNext: { setup: number; grant: number } | null;
  /** The live run's last best-so-far, whoever is on screen: a switch back to
   *  the running champion shows it at once rather than an empty table until
   *  the next top event (they come every ~5 s). */
  liveTop: LiveTop | null;
  /** Provenance of `outcome` once it has been persisted (or restored from
   *  the store) — when it finished, how long it took, and what the vault
   *  looked like then. Drives the Results provenance line. */
  outcomeMeta: (RunProvenance & Pick<SavedRun, "inputDigest">) | null;
  /** The saved config the live settings came from, and the settings as they
   *  were AT that load — the dirty comparison's baseline. */
  loadedPresetId: string | null;
  loadedPresetSettings: OptimizerSettings | null;
  /** The same pair per PANEL preset scope (proposal §2). */
  loadedPanel: PanelLoadState;
} = {
  data: null,
  dump: null,
  heroes: null,
  championId: null,
  teamId: null,
  pendingTab: null,
  tab: "stats",
  customPlan: defaultAdHocPlan(),
  customPlace: null,
  settings: new Map(),
  settingsDoc: null,
  outcome: null,
  outcomeChampion: null,
  currentDamage: null,
  currentScore: null,
  currentSetAxes: null,
  potentials: null,
  outcomeSettings: null,
  stoppedConverged: null,
  stackMerged: null,
  stackNext: null,
  liveTop: null,
  outcomeMeta: null,
  loadedPresetId: null,
  loadedPresetSettings: null,
  loadedPanel: {},
};

// The session hears every tags and teams write AT MODULE LEVEL, not in a
// mount effect (a team changed on the Teams page
// came back wrong here). A mount effect unsubscribes while the page is off
// screen, and this session does not sleep then: the run queue's drive loop
// reads `session.data` through `QueueCtx.data`, so a team edited on the
// Teams page mid-run was searched as it WAS — and the run's snapshot refresh
// then wrote that stale copy back over the edit. The page's own effects
// below only re-render from what this has already applied.
onTagsSaved((accountId, tags) => {
  const current = session.data;
  if (!current || current.accountId !== accountId || current.tags === tags) return;
  session.data = { ...current, tags };
});
onTeamsSaved((accountId, teams) => {
  const current = session.data;
  if (!current || current.accountId !== accountId || current.teams === teams) return;
  session.data = { ...current, teams };
});

/** Per panel: which preset it loaded, and that panel's slice AS LOADED — the
 *  baseline its dirty dot compares against, exactly like the config's. */
type PanelLoadState = Partial<Record<PanelScope, { id: string; slice: PresetSlice }>>;

/** How long a background fetch coalesces a slider DRAG — one request per
 *  pixel is what the debounce exists to stop. A champion switch is exempt
 *  (`useSubjectDebounce`), so this is only ever paid for a settings edit. */
const FETCH_DEBOUNCE_MS = 250;

/**
 * How long the Stats tab's reachable-ceiling scan yields to the cheap reads
 * beside it — and the reason it goes LAST, and never at zero.
 *
 * The other three fetches are plain store reads (`optimizer_pool_preview`,
 * `optimizer_skill_profile`, `optimizer_effect_rows` are synchronous `fn`s
 * Rust-side); this one is `spawn_blocking` and runs eight single-stat ghost
 * SEARCHES plus a time-capped eHP ghost. Firing them together put real solver
 * work in front of the reads that draw the champion's skills and her target,
 * and the user waited on the wrong thing ("his skill
 * and the enemy/target is only updated like a second later").
 *
 * The delay is what enforces the order — effects cannot be reordered by
 * declaration alone once every debounce is zero. This is long enough for the
 * three reads to have been issued and short enough that the Reachable column
 * still fills while the user is reading the tab.
 *
 * The scan deliberately takes NO `useSubjectDebounce` switch exemption: that
 * exemption's whole value is going at 0 ms, and 0 ms is exactly what this must
 * never do. Sitting above `FETCH_DEBOUNCE_MS` as well, it yields on a drag and
 * on a switch alike — one number doing one job, rather than a hook whose two
 * answers a floor would both discard.
 */
const CEILINGS_YIELD_MS = 400;

/** Champions-page → Optimizer jump: preselect a champion BEFORE this page
 *  mounts. The session keeps the choice; loadStore only fills a selection
 *  that is still null (and an account switch clears it as usual).
 *
 *  SEVERAL TICKED ARE A TEAM. The roster's Optimize
 *  acts on what is ticked, exactly as the subject dialog's Champions tab
 *  does: one champion is single-champion mode, two or more become the
 *  unnamed team — the same draft that tab builds, so the two gestures land
 *  on one subject rather than two that look alike. The jump lands on the
 *  Team setup tab there, because that is what the page is now about.
 *
 *  `checked` is the roster's live ticks and may hold the picked champion or
 *  not; she LEADS either way — a double click names her, and the member she
 *  names is the one the page opens on.
 *
 *  EITHER WAY IT STATES THE WHOLE SUBJECT — the champion AND the team — so
 *  the jump REPLACES what the Optimizer was on. It used to set the champion
 *  alone, and a team already up there kept standing: the invariant
 *  `setSubject` enforces then pulled the pick back to a member of that team,
 *  and the champion the user had just double-clicked never appeared
 *  ("the champ isn't handled at all"). A jump from another
 *  screen is a fresh answer to "who am I working on?", not an edit to the
 *  old one. */
export function presetOptimizerChampion(championId: number, checked?: readonly number[]) {
  session.championId = championId;
  // The team goes, whichever branch runs: one champion is not a team, and
  // several ticked are a DRAFT rather than the stored team that was up.
  session.teamId = null;
  const ids = checked ?? [];
  if (ids.length < TEAM_MIN_MEMBERS) {
    // …and so does the draft, for the same reason: she is the subject now,
    // and a scratch left standing would be restored over her.
    session.customPlan = defaultAdHocPlan();
    session.customPlace = null;
    session.pendingTab = "stats";
    return;
  }
  // The DRAFT, not a stored team: nothing here has a name yet, and naming it
  // is `Save as team`'s job on the other side of the jump.
  const plan = defaultAdHocPlan();
  plan.members = ids.map(newTeamMember);
  session.customPlan = plan;
  session.customPlace = null;
  session.pendingTab = "team";
}

/** Write one champion's OWN settings into both caches at once: this page's
 *  session map (what its panels are a view of) and the shared one a cue reads
 *  from any screen (`cue.ts`). Two maps because they answer different
 *  questions — but they answer them about the same document, so they are
 *  never written apart. */
function setOwnSettings(heroId: number, next: OptimizerSettings) {
  session.settings.set(heroId, next);
  publishHeroSettings(heroId, next);
}

/**
 * Put champions' OWN optimizer setups back to the factory defaults — the
 * Champions page's "Clear optimizer settings".
 *
 * Written from outside the Optimizer, so it has to reach the session's cache
 * as well as the store: the page reads a champion's settings from that map
 * when she is selected, and clearing only the store would leave the old setup
 * on screen until a reload.
 *
 * Their OWN documents, and nothing else. A team holds its own copy of a
 * member (`TeamMemberPlan.settings`), which is a separate document by design
 * — clearing a champion here must not reach into any team she sits in, the
 * same rule `changeSettingsOf` states from the other side. The Optimizer's own
 * picker routes through that instead, because it HAS a team on screen.
 */
export function clearOwnOptimizerSettings(
  accountId: string,
  championIds: readonly number[],
  fresh: () => OptimizerSettings,
) {
  for (const id of championIds) {
    const next = fresh();
    setOwnSettings(id, next);
    if (session.championId === id) session.settingsDoc = next;
    void api.storeSaveSettings(accountId, id, next).catch(() => {});
  }
}

/** Teams-page → Optimizer jump: open the Team setup tab on this team BEFORE
 *  the page mounts — Optimize there is then one press away.
 *
 *  The subject moves to MEMBER 1 unconditionally, not
 *  merely when the champion on screen is a stranger to the team the way
 *  `pickTeam` has it. This jump arrives from another screen: whoever the
 *  Optimizer was last left on is not a pick the user just made here, so
 *  landing on her reads as the wrong champion rather than as a selection
 *  kept. The team is passed in because the Teams page holds it — the
 *  Optimizer's own account cache is still null on a first visit. */
export function presetOptimizerTeam(teamId: string, team: Team) {
  session.teamId = teamId;
  session.pendingTab = "team";
  // Member 1 that IS somebody: one not on this account has nothing to open.
  const first = materializedTeamPlan(team).members.find((m) => !isAbsentId(m.heroId));
  // An empty team keeps whoever was there: the restore below has nobody
  // better to offer, and nulling would only make the tabs go blank.
  if (first != null) session.championId = first.heroId;
}

/** Writes the account's optimizer UI memory — the last champion and the
 *  per-form skill picks — as ONE document. The store replaces the whole
 *  family on every write, so every writer goes through here and always sends
 *  every field; a writer sending only its own would wipe the others'. */
function saveUi(account: AccountData) {
  // This write sends every field, the debounced one's included — so a
  // pending write for THIS account has nothing left to say.
  if (uiSavePending && uiSavePending !== account) flushUi();
  cancelUiSave();
  void api
    .storeSaveUi(account.accountId, {
      lastChampionId: account.lastChampionId,
      formSkills: account.formSkills,
      lastTeamId: account.lastTeamId,
      lastTab: account.lastTab,
      scratchPlan: account.scratchPlan,
      scratchPlace: account.scratchPlace,
      subjectEmpty: account.subjectEmpty,
    })
    .catch(() => {});
}

/** Remember a piece of the optimizer's UI memory, and persist the lot.
 *
 *  The store replaces the whole family per write, so this mirrors onto
 *  `session.data` FIRST and then sends every field (see `saveUi`) — a writer
 *  that sent only its own would wipe the others'. Cheap enough to call on
 *  every pick: one small document, fire-and-forget, errors swallowed exactly
 *  as the champion's own write already does. */
function rememberUi(patch: Partial<AccountData>, opts?: { debounce?: boolean }) {
  const account = session.data;
  if (!account) return;
  // The mirror effects fire on every mount with what is already remembered;
  // writing that back would be a store write (and a dirty profile) for
  // nothing. Small documents, so a structural compare is cheap.
  const same = (Object.keys(patch) as (keyof AccountData)[]).every(
    (k) =>
      Object.is(account[k], patch[k]) || JSON.stringify(account[k]) === JSON.stringify(patch[k]),
  );
  if (same) return;
  Object.assign(account, patch);
  if (!opts?.debounce) {
    saveUi(account);
    return;
  }
  // A pending write for ANOTHER account (a switch inside the window) is
  // sent, not dropped.
  if (uiSavePending && uiSavePending !== account) flushUi();
  cancelUiSave();
  uiSavePending = account;
  uiSaveTimer = window.setTimeout(flushUi, SAVE_DEBOUNCE_MS);
}

/** How long a debounced write waits for the edits to stop — a champion's
 *  settings and the UI document's scratch plan alike, both edited per
 *  keystroke. */
const SAVE_DEBOUNCE_MS = 800;

/** The plan on screen while there is no subject: nobody. The unsaved scratch
 *  stays stored, and picking it again shows it. */
const NO_PLAN = defaultAdHocPlan();
let uiSaveTimer: number | null = null;
let uiSavePending: AccountData | null = null;

function cancelUiSave() {
  if (uiSaveTimer != null) window.clearTimeout(uiSaveTimer);
  uiSaveTimer = null;
  uiSavePending = null;
}

/** Writes a debounced UI write NOW — on the timer, and when the page
 *  unmounts so a page switch inside the window loses nothing. */
function flushUi() {
  const account = uiSavePending;
  cancelUiSave();
  if (account) saveUi(account);
}

/** The metamorph-form button: ONE square, glued to the champion it is about.
 *
 *  It replaces a two-button "Base | Alt form" group that rendered only for a
 *  Mythical — so picking one shoved every control right of it sideways, and
 *  the subject bar changed shape depending on WHO was picked. Now the button
 *  is a fixed square and, in the subject bar, its `reserve` keeps the space
 *  held whether or not this champion has a second form.
 *
 *  The team bar passes `reserve={false}` instead: those chips already scroll
 *  sideways in their own lane, so an absent button costs nothing there — and
 *  reserving after every chip would space them out for no reason. */
function FormButton({
  t,
  form,
  onToggle,
  size,
  height,
  stretch,
  joinedLeft,
}: {
  /** Outside the tree from this component's point of view: it is rendered by
   *  the page, which holds the hook. */
  t: TranslateFn;
  /** 1 = base, 2 = alt. */
  form: number;
  onToggle: () => void;
  /** The square's width — matches whatever it is glued to. */
  size: number;
  /** Its height, when the thing it joins is taller than it is wide. */
  height?: number;
  /** Take the height of the row it sits in, rather than a fixed one. */
  stretch?: boolean;
  /** Joined to a control on its LEFT: square that edge and let the two
   *  borders overlap into one, the way a ToggleButtonGroup does. */
  joinedLeft?: boolean;
}) {
  return (
    <IconLabel
      label={form === 2 ? t("optimizer.altForm") : t("optimizer.baseForm")}
      detail={formTip(t, form)}
    >
      <ToggleButton
        value={2}
        selected={form === 2}
        aria-label={form === 2 ? t("optimizer.altForm") : t("optimizer.baseForm")}
        onChange={onToggle}
        sx={{
          width: size,
          height: stretch ? "auto" : (height ?? size),
          flex: "0 0 auto",
          ...(joinedLeft ? { borderTopLeftRadius: 0, borderBottomLeftRadius: 0, ml: "-1px" } : {}),
        }}
      >
        <ChangeCircleRounded fontSize="small" />
      </ToggleButton>
    </IconLabel>
  );
}

/** One team-bar member, draggable into place.
 *
 *  The bar's left-to-right order IS the running order — first in line picks
 *  gear first — so the chips are the one surface where it can be both read
 *  and changed. That is what let the Team setup tab drop its members list
 *  entirely: a horizontal strip of portraits says "who, and in what order"
 *  better than a column of rows ever did.
 *
 *  The whole chip drags; the pointer sensor's own travel threshold is what
 *  keeps a plain click a click, so no drag handle is needed (the roster
 *  rows on the Champions page work the same way). */
function SortableMember({ id, children }: { id: number; children: ReactNode }) {
  // `attributes` is deliberately NOT spread (clicking
  // a chip stopped selecting its champion). dnd-kit's a11y attributes make
  // the wrapper a `role="button"` with its own tabindex, which swallowed the
  // click meant for the ToggleButton inside it — and put a second, nameless
  // button over every member. The chip itself is the control; this element
  // only carries the pointer listeners that start a drag.
  const { listeners, setNodeRef, transform, transition, isDragging } = usePointerSortable({ id });
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      className={DRAG_HANDLE_CLASS}
      sx={{
        display: "flex",
        alignItems: "stretch",
        flex: "0 0 auto",
        cursor: "grab",
        touchAction: "none",
        transform: CSS.Transform.toString(transform),
        transition,
        // The dragged chip stays in place as a ghost while its neighbours
        // slide, so the gap it leaves shows where it would land.
        opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
        // Above its neighbours while it moves, or the ones it passes over
        // paint on top of it.
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      {children}
    </Box>
  );
}

/** One member on the team bar: portrait, short name and, for the one who
 *  leads, the flag. */
export function MemberChip(props: {
  heroId: number;
  row: RosterChamp | null;
  /** No copy on this account any more: what is known of her. */
  gone?: RosterChamp | ArtFace | null;
  name: string;
  source: FaceSource | null;
  leads: boolean;
  selected: boolean;
  onMenu: (at: MenuAt) => void;
  onPick: () => void;
  onResults: () => void;
}) {
  const t = useT();
  const { row, gone, leads } = props;
  return (
    <ToggleButton
      value={props.heroId}
      selected={props.selected}
      {...rowMenuProps(props.name, props.onMenu)}
      onKeyDown={(e) => {
        if (!isMenuKey(e)) return;
        e.preventDefault();
        props.onMenu(menuUnder(e.currentTarget));
      }}
      onChange={props.onPick}
      onDoubleClick={props.onResults}
      sx={{
        gap: CONTROLS.gap.toolbar,
        whiteSpace: "nowrap",
        position: "relative",
        overflow: "visible",
      }}
    >
      {/* The leader's flag rides on her CHIP, not on
          the subject strip above: the chips are the field order, the strip is
          the subject's name. On the chip's bottom-left corner, half over its
          edge: the portrait is too small to give up a corner to it. */}
      {leads && <LeadFlag corner="bottom" side="left" hang hover={false} />}
      {row && props.source && (
        // The chip's own menu carries her (`ChampSubmenuRow`).
        <ChampFace
          champ={row}
          name={rosterShortName(row)}
          menu={false}
          source={props.source}
          info={leads ? t("field.leads") : undefined}
        >
          <ChampAvatar champ={row} size={CONTROLS.queueRail.avatar} />
        </ChampFace>
      )}
      {gone && (
        // No copy here any more: her type's card.
        <ChampFace
          champ={{ typeId: gone.typeId }}
          name={gone.name ?? t("champion.gone")}
          menu={false}
          source={{ k: "kind", typeId: gone.typeId }}
        >
          {isRosterChamp(gone) ? (
            <ChampAvatar champ={gone} size={CONTROLS.queueRail.avatar} />
          ) : (
            <ArtAvatar face={gone} size={CONTROLS.queueRail.avatar} />
          )}
        </ChampFace>
      )}
      {/* SHORT names on the chips: the row is a lane of
          up to six, and the game's own short name is what identifies a
          champion at a glance — the full one ("Hierophant Lazarius") spends
          the lane's width on a title the avatar beside it already carries. */}
      {props.name}
    </ToggleButton>
  );
}

/** The team link in a shared card's header, showing the state it is in. */
export function TeamLinkButton(props: { linked: boolean; what: string; onClick: () => void }) {
  const t = useT();
  const { linked, what } = props;
  const label = linked
    ? t("optimizer.unlinkFromTeam", { what })
    : t("optimizer.linkToTeam", { what });
  return (
    <IconLabel
      label={label}
      detail={
        linked
          ? t("optimizer.scenarioLinkedTip", { what })
          : t("optimizer.scenarioUnlinkedTip", { what })
      }
    >
      <IconButton
        aria-label={label}
        onClick={props.onClick}
        // Linked is the DEFAULT and the quiet state; unlinked is the
        // exception worth seeing, so that is the one that is coloured.
        sx={linked ? undefined : { color: "warning.main" }}
        {...manualMark("manual.opt.team.linkMid")}
      >
        {linked ? <LinkRounded fontSize="small" /> : <LinkOffRounded fontSize="small" />}
      </IconButton>
    </IconLabel>
  );
}

/** `heroId` takes `toHeroId`'s place in the running order — the one move
 *  both the team bar and the run queue's member rows make. */
function moveMemberTo(p: TeamPlan, heroId: number, toHeroId: number) {
  const from = p.members.findIndex((m) => m.heroId === heroId);
  const to = p.members.findIndex((m) => m.heroId === toHeroId);
  if (from < 0 || to < 0) return;
  const [moved] = p.members.splice(from, 1);
  p.members.splice(to, 0, moved);
}

/** The hover that explains it, in both places it appears. */
function formTip(t: TranslateFn, form: number): string {
  return form === 2 ? t("optimizer.altFormTip") : t("optimizer.baseFormTip");
}

/**
 * Silent self-check after every capture: our gear model must reproduce the
 * game's own artifacts bonus (the account-wide sweep proved 0.0 error, so a
 * drift here means a game patch or model regression). Never throws, never
 * shows UI — a warning in the shared log is the alarm.
 */
function assertGearParity(
  data: AccountData,
  heroId: number,
  sheets: { base: number[] | null; artifactsBonus: number[] | null },
): void {
  const champ = data.champions.find((c) => c.id === heroId);
  if (!champ || !sheets.base || !sheets.artifactsBonus) return;
  const pieces = Object.values(champ.equipped)
    .map((id) => data.pieces.find((p) => p.id === id))
    .filter((p) => p != null)
    .map((p) => toSolverPiece(p));
  api
    // Wire sheets are solver-width; the oracle capture is classic-8 by
    // nature, so only those axes can (and may) be compared — anomalous
    // stats never appear on a CalcArtifactsBonus sheet.
    .optimizerGearBonus({ pieces, base: solverSheet(sheets.base) })
    .then((ours) => {
      const drift = coreSlice(ours)
        .map((v, axis) => ({ axis, delta: v - (sheets.artifactsBonus?.[axis] ?? 0) }))
        .filter(({ axis, delta }) => Math.abs(delta) >= (PERCENT_AXES.has(axis) ? 0.001 : 1));
      if (drift.length > 0) {
        console.warn(
          `gear-model drift on hero ${heroId}: ` +
            drift.map(({ axis, delta }) => `${STAT_LABELS[axis]} ${delta.toFixed(2)}`).join(" · "),
        );
      }
    })
    .catch(() => {});
}

/** The scratch team's name, stamped with the moment of the press. Outside
 *  the component on purpose: it reads the clock, and only the press that
 *  stores the team calls it — never a render. */
function customTeamNameNow(
  ...args: Parameters<typeof customTeamName> extends [...infer A, string] ? A : never
): string {
  const now = Date.now();
  return customTeamName(...args, `${whenDate(now, now)} ${whenClock(now)}`);
}

/** Each tab's name, for a picture's caption (the camera in the tab row). */
const OPTIMIZER_TAB_LABEL = {
  team: "optimizer.tabTeam",
  stats: "optimizer.tabStats",
  scenario: "optimizer.tabScenario",
  sets: "optimizer.tabSets",
  slots: "optimizer.tabSlots",
  pool: "optimizer.tabCandidates",
  results: "optimizer.tabResults",
} as const satisfies Record<string, I18nKey>;

export default function OptimizerPage() {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const { online, viewAccount, sync, syncing, syncEpoch, config, configSettled, holdLiveSync } =
    useApp();
  const t = useT();
  const shape = useWindowShape();
  const confirm = useConfirm();
  const [data, setData] = useState<AccountData | null>(session.data);
  const [heroes, setHeroes] = useState<Map<number, HeroRow>>(() => session.heroes ?? new Map());
  const [championId, setChampionId] = useState<number | null>(session.championId);
  // The team bar's subject: a stored team, or null = the Custom scratch.
  // Team setup itself is a TAB now (the strip's first), not a mode.
  const [teamId, setTeamId] = useState<string | null>(session.teamId);
  /**
   * THE SUBJECT WRITE — the page's champion and its team are ONE fact, and
   * this is the only place that sets either (a team
   * was shown in the header while the champion picker named somebody that
   * team had never heard of).
   *
   * They used to be two `useState`s written independently from a dozen call
   * sites, and only two of those reconciled them. The rest set a champion and
   * left whatever team was up standing beside her — which is not merely
   * untidy: while a team is shown the live settings document is the TEAM's
   * copy of that member (`loadMemberDoc`), so a stranger on screen meant the
   * panels were editing a member document that did not exist. Three sites
   * were wrong in exactly that way: the picker's single-champion branch, the
   * history's single-run restore, and the store restore, which brought a
   * champion back and then a stored team that need not contain her.
   *
   * THE INVARIANT, in one place so it cannot drift: while `teamId` names a
   * team that HAS members, `championId` is one of them. The team WINS — it
   * is the bigger subject, and the caller who just picked one is telling the
   * page what it is about (the rule `pickTeam` already argued for; this only
   * makes it true for every writer instead of one).
   *
   * A partial write keeps the other half: `{ championId }` alone leaves the
   * team standing, and then the invariant decides whether it may.
   *
   * An EMPTY stored team is deliberately exempt — it has no membership to
   * satisfy, and nulling the champion to honour a team with nobody in it
   * would blank every tab. `isTeam` already counts such a team as a team.
   *
   * It never touches MEMBERSHIP: this navigates, `setMembers` edits.
   */
  const setSubject = useCallback((next: { championId?: number | null; teamId?: string | null }) => {
    const teamId = "teamId" in next ? (next.teamId ?? null) : session.teamId;
    if ("teamId" in next) setTeamId(teamId);
    const team = teamId != null ? session.data?.teams.teams[teamId] : null;
    const members = team ? materializedTeamPlan(team).members : [];
    setChampionId((current) => {
      const picked = "championId" in next ? (next.championId ?? null) : current;
      // NO TEAM picked over an empty page: the unsaved scratch is what that
      // row names, so its first member takes the screen and shows it.
      if (picked == null && teamId == null) return session.customPlan.members[0]?.heroId ?? null;
      // A team with members keeps the pick only while she is one of them;
      // anyone else is corrected to the first, which is what "this team is
      // the subject now" means.
      if (members.length > 0 && (picked == null || !members.some((m) => m.heroId === picked)))
        return members[0].heroId;
      return picked;
    });
  }, []);

  /** Bumped whenever the team's shared scenario is re-aimed from OUTSIDE the
   *  Team setup tab — today only the archive seed. The tab holds the two
   *  shared cards in a `useState` seeded from the plan at MOUNT, so a plan
   *  rewritten underneath it leaves the card showing what it had: the seed
   *  wrote the new fight and the user kept reading the old one.
   *  Folded into the tab's `key`, so a re-aim remounts it on the
   *  fresh plan. An EDIT made in the tab must not bump it — that would remount
   *  the card the user is typing into. */
  const [aimEpoch, setAimEpoch] = useState(0);
  // The CUSTOM scratch, session-kept like the champion pick (it survives page
  // switches); this state is its render view. Declared up here with the team
  // it is the alternative to, because `loadStore` below restores both.
  const [customPlan, setCustomPlan] = useState<TeamPlan>(session.customPlan);
  const [customPlace, setCustomPlace] = useState<FightPlace | null>(session.customPlace);
  // DURABLE. It used to be session-only on the
  // reasoning that queueing is what makes a scratch durable — it autosaves as
  // a real team. True, but it made the restart the one event that threw away
  // work the user could see on screen and had not been asked about. Keeping
  // it changes no other contract: still unnamed, still not in `teams`, and
  // queueing it still autosaves it as a real team.
  // Debounced: the scratch is edited per keystroke, and each write is the
  // whole UI document. Flushed when the page goes, so nothing is dropped.
  useEffect(() => {
    rememberUi({ scratchPlan: customPlan, scratchPlace: customPlace }, { debounce: true });
  }, [customPlan, customPlace]);
  useEffect(() => () => flushUi(), []);
  useEffect(() => {
    session.teamId = teamId;
    // …and durably, so a restart reopens on the same subject the champion
    // does. The mirror effect is the choke point:
    // `setTeamId` is called from a dozen places, and hanging the write on
    // each would be a dozen chances to forget one.
    // A team on screen is a subject, so the page is no longer empty.
    rememberUi(teamId != null ? { lastTeamId: teamId, subjectEmpty: false } : { lastTeamId: null });
  }, [teamId]);
  // The queue's runner and the live-search watcher tick this page (the run
  // rail, the morphing Optimize/Queue buttons, the queue card).
  useQueueEpoch();
  const [pickedTab, setPickedTab] = useState<TabId>(() => {
    const t = session.pendingTab;
    session.pendingTab = null;
    // A cross-page jump wins; otherwise resume where this page was left.
    return t ?? session.tab;
  });
  // A FRESH scenario, wherever one is built: the first champion shown, a
  // champion switched to that has none yet, a slice or the whole card put
  // back. The Enemy card starts at Settings → Enemy defaults every time, and
  // ONLY then — a scenario the user has already edited is never re-seeded by
  // a config change.
  const freshSettings = useCallback(
    () => defaultSettingsFor(config),
    // The WHOLE config: a default aimed at a named target resolves through
    // the target list, so re-aiming one re-seeds a fresh card too.
    [config],
  );
  const [settings, setSettings] = useState<OptimizerSettings>(freshSettings);
  /** The champion the page may fetch FOR — null for the one render where the
   *  selection has moved but her settings have not yet been loaded.
   *
   *  `championId` changes one render before `settings` does (the selection
   *  effect below is what swaps them in), so for exactly one pass the page
   *  holds the NEW champion beside the OLD champion's scenario. A fetch keyed
   *  on the champion alone fires in that pass — against a fight that is not
   *  hers — and then again when the settings catch up: the first answer is
   *  discarded, and the second pays a full debounce, because by then the
   *  champion no longer looks "just switched". That double hop is the wait
   *  the user sees ("his skill and the enemy/target is only
   *  updated like a second later").
   *
   *  Derived rather than stored: `session` already knows whose settings these
   *  are, so asking it during render cannot drift the way a second state
   *  would.
   *
   *  Checked against `session.settingsDoc` — the document the selection effect
   *  actually loaded — rather than against `session.settings` directly: while
   *  a team is shown the live document is the TEAM'S copy of the member's
   *  setup, which is not in the champion map at all, and comparing against the
   *  map would leave this null for the whole time a team is open (and every
   *  background fetch frozen with it). */
  // Nobody the solver can be asked about when she is not on this account.
  const settingsOwner =
    championId != null && !isAbsentId(championId) && settings === session.settingsDoc
      ? championId
      : null;
  /** The seeded base every DECODE must use — `loadStore` and `showSavedRun`
   *  are deliberately dependency-free (they read `session`, which outlives the
   *  page), so the config reaches them through a ref rather than by making
   *  them re-create on every config change. */
  const freshSettingsRef = useRef(freshSettings);
  useEffect(() => {
    freshSettingsRef.current = freshSettings;
  }, [freshSettings]);
  /** The live search — queue-driven, or an orphan from before a webview
   *  reload — as the module-level watcher tracks it (src/optimizer/queue.ts:
   *  clocks, stage, convergence; module state so a page switch can never
   *  freeze them). The epoch subscription above re-renders this page on
   *  every change, so reading it during render is sound. */
  const w = searchWatch;
  /** THIS champion's run — what the Results tab's live note and the config
   *  bar's busy state key on. The run RAIL shows the live search regardless
   *  of the picked champion — watching no longer means
   *  re-finding the subject. */
  const running = w.live && (w.championId == null || w.championId === championId);
  const [outcome, setOutcome] = useState<SolverOutcome | null>(session.outcome);
  const [currentDamage, setCurrentDamage] = useState<number | null>(session.currentDamage);
  const [currentScore, setCurrentScore] = useState<number | null>(session.currentScore);
  const [outcomeSettings, setOutcomeSettings] = useState<OptimizerSettings | null>(
    session.outcomeSettings,
  );
  const [runSeconds, setRunSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  /** The edit the timer above has not written yet — flushed when the page
   *  unmounts, so leaving mid-debounce cannot leave the store (and every
   *  cache another screen rebuilds from it) one edit behind. */
  const pendingSaveRef = useRef<{
    accountId: string;
    championId: number;
    next: OptimizerSettings;
  } | null>(null);
  const flushSettingsSave = useCallback(() => {
    const p = pendingSaveRef.current;
    if (p == null) return;
    pendingSaveRef.current = null;
    saveTimerRef.current = null;
    void api.storeSaveSettings(p.accountId, p.championId, p.next).catch(() => {});
  }, []);
  useEffect(
    () => () => {
      if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
      flushSettingsSave();
    },
    [flushSettingsSave],
  );
  /** Provenance of the shown outcome (see session.outcomeMeta). */
  const [outcomeMeta, setOutcomeMeta] = useState(session.outcomeMeta);
  /** Saved configs and the one currently loaded (see session.loadedPreset*).
   *  Restored from the cached account like every other piece of page state:
   *  `loadStore` is the only other filler and it is SKIPPED once the session
   *  holds a decoded account, so starting empty here made a sidebar switch
   *  (and back) show a champion with no saved configs at all — they were
   *  never gone from the store, just off the screen. */
  const [presets, setPresets] = useState<OptimizerPreset[]>(() => session.data?.presets ?? []);
  const [loadedPresetId, setLoadedPresetId] = useState<string | null>(session.loadedPresetId);
  /** Panel presets (proposal §2) and, per panel, the one it loaded — the same
   *  pair as above, one scope down. Account-wide, so they survive a champion
   *  switch; the loaded marks live in the session for the same reason the
   *  config's do. */
  const [panelPresets, setPanelPresets] = useState<PanelPreset[]>(
    () => session.data?.panelPresets ?? [],
  );
  const [loadedPanel, setLoadedPanel] = useState<PanelLoadState>(() => session.loadedPanel);
  const [configNote, setConfigNote] = useState<string | null>(null);
  // A confirmation is transient: it says the save/load landed and then gets
  // out of the way. Errors keep their dismissible Alert — those are read.
  useEffect(() => {
    if (configNote == null) return;
    const t = window.setTimeout(() => setConfigNote(null), CONFIG_NOTE_MS);
    return () => window.clearTimeout(t);
  }, [configNote]);

  // A team member NOT ON THIS ACCOUNT is the champion her file carried
  // (`absentChampion`): her tabs draw, her settings edit, and nothing is
  // asked of the game or the solver about her (`isAbsentId` gates those).
  const stored: UiChampion | null = useMemo(
    () =>
      championId == null
        ? null
        : (data?.champions.find((c) => c.id === championId) ??
          absentChampion(championId, (teamId != null && data?.teams.teams[teamId]) || null)),
    [data, championId, teamId],
  );

  // ONE champion's sheets, re-read from the game the moment she is selected.
  //
  // The sync cannot see every change: the roster row it diffs against carries
  // level, rank, gear and location and says NOTHING about masteries, so a
  // champion whose picks moved since her last capture is "unchanged" and
  // keeps a stale sheet forever (Rhaia the Mourned,
  // 15 masteries in game, none in the app — her stored capture was taken when
  // she had none). The backend has always offered this per-hero read; the
  // call site was lost in a refactor, so nothing used it. It also writes
  // through to the store, so the fix outlives the session.
  const [captured, setCaptured] = useKeyedResult<ReturnType<typeof decodeCapture>>();
  const captureKey =
    stored && online && !isAbsentId(stored.id) ? `${stored.id}:${stored.typeId}` : "";
  useEffect(() => {
    if (stored == null || !online || isAbsentId(stored.id)) return;
    let alive = true;
    void api
      .storeCaptureHero(stored.id, stored.typeId)
      // A failed read leaves the stored sheets alone — never a blank champion.
      .then((cap) => alive && setCaptured(captureKey, decodeCapture(cap)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [captureKey, stored, online, setCaptured]);

  const champ: UiChampion | null = useMemo(() => {
    const fresh = captured(captureKey);
    return stored && fresh ? withCapture(stored, fresh) : stored;
  }, [stored, captured, captureKey]);
  // Her type's top ascension — what Level and ascension raises her to.
  const topAscension = useHeroAuras(champ ? [champ.typeId] : []).get(
    champ?.typeId ?? -1,
  )?.topAscension;

  // The sets she has on right now — the Sets tab's reference line. Memoized
  // on the vault: resolving equipped ids against a LIST is the quadratic scan
  // the piece index exists to avoid.
  const wornSets: [number, number][] = useMemo(
    () => (data && champ ? wornSetsIndexed(champ, pieceIndex(data.pieces)) : []),
    [data, champ],
  );

  // Worn-gear anomalous totals — the Results tab's per-build anomalous
  // columns (the oracle sheets never carry these stats, so worn pieces are
  // the source). The Stats tab has no anomalous rows: they are scenario
  // modifiers, scored through the Scenario tab's folds.
  const anomCurrent: number[] | null = useMemo(
    () => (data && champ ? wornAnomTotals(data, champ) : null),
    [data, champ],
  );

  /** Takes whatever result is on screen off it — the one door, so no caller
   *  can clear half the outcome and leave the rest describing a run that is
   *  no longer shown. */
  const clearOutcome = useCallback(() => {
    session.outcome = null;
    session.outcomeChampion = null;
    session.outcomeSettings = null;
    session.currentDamage = null;
    session.currentScore = null;
    session.currentSetAxes = null;
    session.potentials = null;
    session.stoppedConverged = null;
    session.outcomeMeta = null;
    setOutcome(null);
    setOutcomeSettings(null);
    setCurrentDamage(null);
    setCurrentScore(null);
    setOutcomeMeta(null);
    setRunSeconds(null);
  }, []);

  // Store load; switching to a different account resets the selection.
  const loadStore = useCallback(
    async (accountId?: string) => {
      const dump = await readStore(accountId, session.dump);
      if (!dump) return false;
      const switched = session.data != null && session.data.accountId !== dump.accountId;
      // A re-decode (a sync, a tag write) over a page the user emptied keeps
      // it empty, whatever the store read back says; any other decode with
      // nobody on screen restores — the first sync of a roster too.
      const emptied = !switched && session.data?.subjectEmpty === true;
      const decoded = withPendingWrites(decodeAccount(dump, freshSettingsRef.current()));
      if (emptied) decoded.subjectEmpty = true;
      session.data = decoded;
      session.dump = dump;
      setData(decoded);
      shareAccount(dump, decoded);
      // Per-champion settings arrive with the dump.
      session.settings = new Map(
        Object.entries(dump.settings).map(([id, s]) => [
          Number(id),
          mergeSettings(s, freshSettingsRef.current()),
        ]),
      );
      // …and the SAME decode is published where a cue from any screen can
      // read it. This page's session map stays what its own panels are a view
      // of; the shared one is what makes the roster's cue carry a champion's
      // real setup instead of factory defaults (`cue.ts`).
      publishSettingsMap(decoded.accountId, session.settings);
      // …and the LIVE document is re-pointed at the champion on screen's new
      // entry. `settingsOwner` answers "whose settings are these?" by IDENTITY
      // against `session.settingsDoc`, and the selection effect only re-runs
      // when the champion CHANGES — so a reload that keeps the selection (a
      // sync, an account follower) would otherwise leave React's copy pointing
      // at an object no longer in the map, `settingsOwner` null forever, and the
      // background fetches frozen until the user picked someone else.
      if (session.championId != null) {
        let entry = session.settings.get(session.championId);
        if (entry == null) {
          entry = freshSettingsRef.current();
          setOwnSettings(session.championId, entry);
        }
        // …and while a TEAM is shown the live document is ITS copy of the
        // member, which the reload has just re-decoded into a new object too.
        // Resolved from the decoded teams rather than from `shownPlan`, because
        // this runs outside the render that derives it.
        const shownTeam = session.teamId ? decoded.teams.teams[session.teamId] : null;
        const plan = shownTeam ? materializedTeamPlan(shownTeam) : session.customPlan;
        const member = plan.members.find((m) => m.heroId === session.championId) ?? null;
        // A member with no copy yet keeps HER document until the selection
        // effect seeds one — this path only re-points, it never writes a plan.
        entry = teamMemberSettings(member, entry, decoded.presets);
        session.settingsDoc = entry;
        setSettings(entry);
      }
      // The run queue rides the same dump; adopted on an account switch only.
      // Teams come with the dump: decode needs them to know a team entry's
      // champions, which is what decides who builds a champion two entries share.
      adoptQueue(decoded.accountId, dump.optimizerQueue, decoded.teams);
      setPresets(decoded.presets);
      setPanelPresets(decoded.panelPresets);
      if (switched) {
        session.championId = null;
        // The team subject and the scratch are per account exactly as the
        // champion is — carrying them across a switch would show one account's
        // team over another's roster. Nulling them here is what makes the
        // restore below re-run for the account just loaded.
        // …EXCEPT a team that IS this account's: a jump from the Teams page
        // names it before this load answers, and a team id is unique across
        // accounts, so finding it here means it was meant.
        if (session.teamId == null || decoded.teams.teams[session.teamId] == null) {
          session.teamId = null;
          setTeamId(null);
        }
        session.customPlan = defaultAdHocPlan();
        setCustomPlan(session.customPlan);
        session.customPlace = null;
        setCustomPlace(null);
        // Configs are per account, so the loaded one goes with the account.
        session.loadedPresetId = null;
        session.loadedPresetSettings = null;
        session.loadedPanel = {};
        setLoadedPresetId(null);
        setLoadedPanel({});
        setChampionId(null);
        clearOutcome();
      }
      // A page left EMPTY reopens empty: nobody is restored, only the scratch
      // (No team brings it back) and the tab.
      if (!emptied && session.championId == null && decoded.champions.length > 0) {
        if (!decoded.subjectEmpty) {
          // The champion last worked on (persisted per account), else highest
          // level as a sensible first-run default.
          const restored =
            decoded.lastChampionId ??
            [...decoded.champions].sort((a, b) => b.level - a.level)[0].id;
          session.championId = restored;

          // THE REST OF THE SUBJECT, restored with her
          // (the champion came back and her team did not). Gated on the same
          // "nothing picked yet" condition, so an ordinary re-decode — a sync,
          // a tag write — never yanks the subject out from under someone
          // mid-edit; only a fresh page over a fresh account restores.
          //
          // The team is already validated by the decode against the teams that
          // actually loaded, so a team deleted between sessions arrives as null
          // and lands on the Custom scratch.
          //
          // ONE write with the champion, so the pair is reconciled on arrival:
          // the stored champion and the stored team are two independent
          // memories, and nothing ever promised they agree. A team that does
          // not hold the restored champion opens on its first member instead
          // of on a stranger.
          const restoredTeam =
            session.teamId == null && decoded.lastTeamId != null
              ? decoded.lastTeamId
              : session.teamId;
          if (session.teamId == null && decoded.lastTeamId != null)
            session.teamId = decoded.lastTeamId;
          setSubject({ championId: restored, teamId: restoredTeam });
        }
        // An unnamed scratch is only restored when there is no team to show —
        // it is the subject you get INSTEAD of a team, so restoring both would
        // hide it behind the team and leave it to surface later as a surprise.
        if (
          decoded.lastTeamId == null &&
          session.customPlan.members.length === 0 &&
          decoded.scratchPlan != null &&
          decoded.scratchPlan.members.length > 0
        ) {
          session.customPlan = decoded.scratchPlan;
          setCustomPlan(decoded.scratchPlan);
          session.customPlace = decoded.scratchPlace;
          setCustomPlace(decoded.scratchPlace);
        }
        // The tab last left, if this build still has it — an id from a newer
        // build (or a hand-edited store) is not a tab this one can open, and
        // `tab` above already sends a team tab back to Stats when there is no
        // team, so an out-of-date pick cannot strand the page on a blank one.
        if (decoded.lastTab != null && TAB_IDS.has(decoded.lastTab)) {
          const t = decoded.lastTab as TabId;
          session.tab = t;
          setPickedTab(t);
        }
      }
      return true;
    },
    [clearOutcome, setSubject],
  );

  // Loading ≠ no store: the first storeGet +
  // decode takes real seconds on a big account, and the sync prompt must
  // not flash during it.
  // Initialized from the session cache, so a cached page is never "loading":
  // the flag only has to be cleared by the fetch that actually runs below.
  const [storeLoading, setStoreLoading] = useState(!session.data);
  useEffect(() => {
    if (session.data) return;
    // WAIT for the config. It seeds the settings base every stored run and
    // champion row is decoded against (`freshSettingsRef`), and it loads
    // asynchronously — decoding against the bare defaults first means every
    // field a stored run never stated resolves to the shipped fallback while
    // the live settings hold the CONFIGURED one, which is precisely the
    // false "the settings changed since this run".
    //
    // On SETTLED, not on `config` itself. `readConfig` retries and falls back
    // to the factory defaults, so a null one here means the bridge is gone
    // rather than "not yet" — and waiting for a non-null one would keep this
    // page on its loading state forever in exactly that case.
    if (!configSettled) return;
    // THE VIEWED ACCOUNT, not the default one. With no id the store answers
    // for the LIVE account, while the follower effect below asks for the one
    // being viewed — and when that second answer landed on top of the first it
    // read as an account SWITCH, which drops the subject and restores that
    // account's remembered team. So a team jumped to from the Teams page
    // (`presetOptimizerTeam`) flickered and was replaced — only ever on an
    // account that is not the live one.
    // Async: every set here lands in a .catch/.finally, after the await.
    void loadStore(viewAccount ?? undefined)
      .catch((e) => setError(uiMsgFromError(t, e)))
      .finally(() => setStoreLoading(false));
    // viewAccount is deliberately not a dependency: this is the FIRST load,
    // and the follower effect owns every change of account after it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStore, configSettled]);

  // Champion display names from the embedded hero corpus (works offline).
  useEffect(() => {
    if (session.heroes) return;
    heroCorpus()
      .then((map) => {
        session.heroes = map;
        setHeroes(map);
        shareHeroes(map);
      })
      .catch(() => {});
  }, []);

  const heroOf = useHeroLookup(heroes);

  // Store-derived roster rows for the shared picker (works offline).
  // Keyed on `champions` alone, not the whole decoded account: the other
  // families (artifacts, bonuses) are re-decoded on every sync and would
  // rebuild 1600 rows for a change this list cannot show.
  const champions = data?.champions;
  const pickerRows: RosterChamp[] = useMemo(
    () => (champions ? rosterRows(champions, heroOf) : []),
    [champions, heroOf],
  );
  const pickedRow = useMemo(
    () => pickerRows.find((r) => r.id === championId) ?? null,
    [pickerRows, championId],
  );
  const pickerById = useMemo(() => new Map(pickerRows.map((r) => [r.id, r])), [pickerRows]);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** The last row the picker reported the user acting on, kept for the Apply
   *  press. A ref, not state: nothing on this page RENDERS from it — it is a
   *  note about a gesture that already happened, and re-rendering the page
   *  on every click inside the dialog would be work for nobody. Cleared each
   *  time the picker opens, so one visit's pointing never answers the next. */
  const lastActedRef = useRef<number | null>(null);
  /** The team bar's right-click menu: which member, and where to draw it.
   *  Dragging is the fast way to reorder and the picker is the way to change
   *  who is in the team — this is the way that can be SEEN,
   *  and the only one that reaches a precise "move one place". */
  const [memberMenu, setMemberMenu] = useState<{ heroId: number; at: MenuAt } | null>(null);
  /** The member somebody is about to take the place of (`replaceTeamMember`);
   *  null = nobody. */
  const [replacing, setReplacing] = useState<number | null>(null);

  /** Which cards are being copied, and in which direction — the champion
   *  dialog that answers it is ONE mount, not one per tab. */
  const [copyPanel, setCopyPanel] = useState<{
    /** The cards ticked — a tab's own to start with, or every card from the
     *  header; the dialog's chip row edits it. */
    cards: CardScope[];
    dir: "from" | "to";
  } | null>(null);

  // Team mode's subject: the picked team, else the CUSTOM scratch (a fresh session opens on custom settings, not on whichever
  // team happens to be first). A session id whose team has meanwhile been
  // deleted falls back to custom too.
  const shownTeamId = teamId != null && data?.teams.teams[teamId] ? teamId : null;
  const shownTeam = shownTeamId != null ? (data?.teams.teams[shownTeamId] ?? null) : null;
  const customMode = shownTeamId == null;
  /** NOTHING ON SCREEN: no champion and no team (the last queue row removed
   *  while it was the subject). The tabs give way to a hint, there is no
   *  draft, and the scratch stays out of sight until it is picked. */
  const noSubject = championId == null && shownTeamId == null;
  /** WHAT THE NAME BEING TYPED WILL BE GIVEN TO. Null = no dialog up.
   *
   *  The DRAFT on screen, or a squad picked in the subject dialog — the one
   *  standing in the game, or the one that fought a past battle. One naming
   *  step for all three, holding what it is naming. */
  const [namingTeam, setNamingTeam] = useState<
    { kind: "draft" } | { kind: "squad"; members: number[]; pick?: FightSeedPick } | null
  >(null);
  /** The plan Team mode edits: the picked team's (materialized for display —
   *  it only lands on the team on the first edit), else the scratch.
   *
   *  MEMOIZED, and that is load-bearing: a team with no stored plan
   *  materializes a FRESH object per call, and `loadMemberDoc` — hence the
   *  selection effect — depends on this identity. An editable team escapes
   *  because the effect's seed writes the plan back on its first pass; a
   *  LOCKED team refuses that write, so an unmemoized plan re-ran the effect
   *  on every render, each run setting a newly cloned settings document: a
   *  render loop that wrote the UI memory thirty times a second and tripped
   *  React's update limit the moment a dialog opened over it (the
   *  locked-team seed). */
  // WHO LEADS the team on screen: the Aura card fills from her in one press.
  const shownTeamLeader = useMemo(() => {
    if (!shownTeam || !data) return null;
    const lead = teamLeader(shownTeam, champIndex(data.champions));
    return lead ? { typeId: lead.typeId, name: champDisplayName(lead, heroOf, t) } : null;
  }, [shownTeam, data, heroOf, t]);
  const shownPlan: TeamPlan = useMemo(
    () => (shownTeam != null ? materializedTeamPlan(shownTeam) : noSubject ? NO_PLAN : customPlan),
    [shownTeam, customPlan, noSubject],
  );
  /** THE TOP ROW'S ORDER: the team's FIELD order —
   *  `Team.order`, what the Teams page shows — over the plan's members. The
   *  run order (`plan.members`) is set in the queue and shown nowhere up
   *  here. The unsaved scratch has no field, so it keeps its pick order. */
  const fieldMembers = useMemo(() => {
    if (!shownTeam) return shownPlan.members;
    const byId = new Map(shownPlan.members.map((m) => [m.heroId, m]));
    return teamMemberIds(shownTeam).flatMap((id) => byId.get(id) ?? []);
  }, [shownTeam, shownPlan]);
  /** Who LEADS, as a place in `fieldMembers` (`leaderAt`). -1 for the
   *  scratch, which has no field. */
  const leadAt = useMemo(
    () =>
      shownTeam
        ? leaderAt(fieldMembers, fieldSize(shownTeam.battle.place), (m) => pickerById.has(m.heroId))
        : -1,
    [shownTeam, fieldMembers, pickerById],
  );
  /** WHERE the subject fights: the stored team's own place, else the
   *  scratch's. One store per subject — the Enemy card's Where row writes it
   *  back through `setShownPlace`. */
  const shownPlace: FightPlace | null = shownTeam != null ? shownTeam.battle.place : customPlace;

  /** Is there a TEAM on screen at all? One champion is not a team, so the
   *  Team setup tab is hidden below two — every card
   *  on it is about something several champions share (a leader's aura, one
   *  enemy, who reserves gear from whom), and none of that has a meaning for
   *  a lone champion. A saved team counts even while it is still empty: it
   *  was deliberately picked, and its setup is where it gets filled. */
  const isTeam = shownTeamId != null || shownPlan.members.length >= TEAM_MIN_MEMBERS;
  /** WHO THE SUBJECT IS, as a list: the plan's members, else the one
   *  champion on screen. The subject dialog's ticks open on it, and its
   *  Apply reads who is new against it — one list, so the two agree. */
  const subjectIds = useMemo(
    () =>
      shownPlan.members.length > 0
        ? shownPlan.members.map((m) => m.heroId)
        : championId != null
          ? [championId]
          : [],
    [shownPlan, championId],
  );

  /** The champion on screen AS A TEAM MEMBER, if she is one — the handle for
   *  both shared-scenario links. Null for a champion in no plan, which is the
   *  cheap path: nothing to merge and nothing to route. */
  const planMember =
    championId == null ? null : (shownPlan.members.find((m) => m.heroId === championId) ?? null);
  /** The team on screen is LOCKED. Asked ONCE, so the Team tab's banner, the
   *  settings fieldset and the write guards cannot disagree.
   *
   *  `customMode` FIRST, and not merely for speed: the Custom scratch has no
   *  stored team, so `shownTeam` is null there and `teamEditable(null)` is
   *  false — the ad-hoc team would read as locked and every panel would go
   *  dead. */
  const shownTeamLocked = !customMode && !teamEditable(shownTeam);
  /** …and whether that reaches the SETTINGS tabs: only for a member, whose
   *  copy of the setup the team owns. A champion in no
   *  team is her own, so her panels stay live beside a locked team. */
  const settingsLocked = shownTeamLocked && planMember != null;
  /** Which shared cards this champion takes from the team. All default ON
   *  (`newTeamMember`), and a champion in no plan takes none — there is no
   *  team document to take from. */
  const teamLinks = useMemo(() => memberLinks(planMember), [planMember]);
  /** The shared halves of the plan, or null when nothing is shared — the same
   *  pair `mergeTeamSettings` and the queue take. */
  const sharedPlan = useMemo(
    () => sharedScenarioOf(shownPlan, shownPlace),
    [shownPlan, shownPlace],
  );

  /** The tab actually on screen. Team setup is HIDDEN below two champions,
   *  so a pick of it is corrected during RENDER rather than by an effect
   *  that would paint one frame of an empty strip first: untick the second
   *  champion while it is open and Stats takes over the same frame. */
  const tab: TabId = !isTeam && pickedTab === "team" ? "stats" : pickedTab;

  // ------------------------------ run history --------------------------------
  // The list beside the picker: every run that was let
  // run, with its results. Per account, metadata only — the full entry is
  // fetched when a row is picked. Keyed on the account so switching reads
  // empty in the same render, never the previous account's runs.
  const [readHistory, setHistoryFor] = useKeyedResult<RunHistoryRow[]>();
  const historyKey = data?.accountId ?? "";
  const history = readHistory(historyKey);
  const refreshHistory = useCallback(
    (accountId: string) =>
      api
        .storeHistoryList(accountId)
        .then((rows) => setHistoryFor(accountId, rows.map(normalizeHistoryRow)))
        .catch(() => {}),
    [setHistoryFor],
  );
  useEffect(() => {
    if (!historyKey) return;
    void refreshHistory(historyKey);
  }, [historyKey, refreshHistory]);

  /** A finished run joins the history — with its results, under the champion
   *  and the settings it scored. The store keeps one row per setup and
   *  champion and applies the configured cap; the list is re-read after so it
   *  shows exactly what the store kept.
   *
   *  The roster is read through a ref so this callback stays STABLE: it feeds
   *  the done-event subscription, and a callback that changed with every sync
   *  would re-subscribe that listener each time. */
  const pickerByIdRef = useRef(pickerById);
  useEffect(() => {
    pickerByIdRef.current = pickerById;
  }, [pickerById]);
  /** `t` through a ref, for the same reason the roster is: both history
   *  callbacks must stay STABLE (they feed the done-event subscription), but
   *  the summary they persist is TRANSLATED — capturing `t` in the closure
   *  would write every later row in whatever language the app started in. */
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const recordHistory = useCallback(
    (run: SavedRun) => {
      const account = session.data;
      if (!account) return;
      const entry: RunHistoryEntry = {
        championName: pickerByIdRef.current.get(run.championId)?.name ?? null,
        run,
      };
      const id = `run-${Date.now().toString(36)}-${run.championId}`;
      void api
        .storeHistoryAdd(
          account.accountId,
          id,
          run.championId,
          run.settings,
          historyMetaOf(entry, tRef.current),
          historyEntryPayload(entry),
        )
        .then(() => refreshHistory(account.accountId))
        .catch(() => {});
    },
    [refreshHistory],
  );

  /** A finished TEAM joins the history as ONE row —
   *  the members ran as one act, so that is what the list shows.
   *
   *  The row is keyed to champion 0 with a setup naming the TEAM, which is
   *  what makes the store's own rule ("the same setup on the same champion
   *  replaces its earlier row") mean "one row per team, refreshed on
   *  re-run" here — no store change needed, and a pinned team row keeps its
   *  pin across re-runs exactly as a champion's does. */
  const recordTeamHistory = useCallback(
    (team: { teamId: string; teamName: string }, runs: SavedRun[]) => {
      const account = session.data;
      if (!account || runs.length === 0) return;
      const entry: RunHistoryEntry = {
        championName: null,
        // The first member's run is the one a champion-shaped reader sees;
        // `memberRuns` carries them all, in the order they ran.
        run: runs[0],
        team: {
          teamId: team.teamId,
          teamName: team.teamName,
          members: runs.map((r) => ({
            heroId: r.championId,
            name: pickerByIdRef.current.get(r.championId)?.name ?? null,
          })),
        },
        memberRuns: runs,
      };
      const id = `team-${Date.now().toString(36)}-${team.teamId}`;
      void api
        .storeHistoryAdd(
          account.accountId,
          id,
          TEAM_HISTORY_CHAMPION,
          { team: team.teamId },
          historyMetaOf(entry, tRef.current),
          historyEntryPayload(entry),
        )
        .then(() => refreshHistory(account.accountId))
        .catch(() => {});
    },
    [refreshHistory],
  );

  const deleteHistory = useCallback(
    (ids: string[]) => {
      const account = session.data;
      if (!account || ids.length === 0) return;
      const gone = new Set(ids);
      // The list answers at once; a failed delete re-reads it from the store.
      // A RESERVING row is never taken out optimistically — the store refuses to
      // delete it, so removing it here would show it vanishing and then
      // reappearing on the next read.
      setHistoryFor(
        account.accountId,
        (readHistory(account.accountId) ?? []).filter((r) => !gone.has(r.id) || r.locked),
      );
      void api
        .storeHistoryDelete(account.accountId, ids)
        .then((removed) => {
          // The store answers how many actually went. Fewer than we asked for
          // means it refused some — rows this list still believed unlocked,
          // pinned meanwhile from elsewhere. The optimistic list is wrong by
          // exactly those rows, so re-read rather than leave them missing.
          if (removed < ids.length) void refreshHistory(account.accountId);
        })
        .catch((e) => {
          setError(t("optimizer.removeHistoryFailed", { error: uiMsgFromError(t, e) }));
          void refreshHistory(account.accountId);
        });
    },
    [readHistory, setHistoryFor, refreshHistory, t],
  );

  /** Pins / unpins one run. The flag flips in the list at once and the store
   *  is told after; a failure re-reads, because the pin decides whether the
   *  cap and Clear all may take the row. */
  const setHistoryLocked = useCallback(
    (id: string, locked: boolean) => {
      const account = session.data;
      if (!account) return;
      setHistoryFor(
        account.accountId,
        (readHistory(account.accountId) ?? []).map((r) => (r.id === id ? { ...r, locked } : r)),
      );
      void api.storeHistorySetLocked(account.accountId, id, locked).catch((e) => {
        // One WHOLE sentence per case — the verb was being spliced into the
        // front of a sentence, which no other language can be asked to take.
        setError(
          locked
            ? t("optimizer.lockRunFailed", { error: uiMsgFromError(t, e) })
            : t("optimizer.unlockRunFailed", { error: uiMsgFromError(t, e) }),
        );
        void refreshHistory(account.accountId);
      });
    },
    [readHistory, setHistoryFor, refreshHistory, t],
  );

  // App-own tags (the champion side is the optimizer's gear-reserve) —
  // persisted per account through the ONE tags write path, which every
  // account cache listens to.
  const saveTags = useCallback((tags: Tags) => {
    const current = session.data;
    if (!current) return;
    const next = { ...current, tags };
    session.data = next;
    setData(next);
    void saveTagsToStore(current.accountId, tags);
  }, []);
  // Teams save the same way tags do — page cache first, then the ONE teams
  // write path, which every account cache listens to. Team mode's plan edits
  // and the queue's snapshot refresh both write here; going straight to the
  // store instead let a Teams-screen edit overlay them away on its refetch.
  const saveTeams = useCallback((teams: Teams) => {
    const current = session.data;
    if (!current) return;
    const next = { ...current, teams };
    session.data = next;
    setData(next);
    void saveTeamsToStore(
      current.accountId,
      teams,
      current.pieces,
      current.teams,
      current.champions,
    );
  }, []);

  /** THE stored team's plan write path: materializes a missing plan (seeded
   *  from the gear snapshot's members), applies the mutation, saves the whole
   *  team. A plan-less team materializes on its FIRST EDIT (or on Cue) —
   *  never by merely being looked at. */
  const patchTeamPlan = useCallback(
    // `teamId`: a team other than the shown one — the run queue reorders
    // any queued team's members in place.
    (mut: (p: TeamPlan) => void, teamId: string | null = shownTeamId) => {
      const account = session.data;
      if (!account || teamId == null) return;
      const next = structuredClone(account.teams);
      const t = next.teams[teamId];
      // A LOCKED team refuses every plan edit, the same as on the Teams
      // page: the switches above are disabled, and this is what guarantees
      // it for anything that still fires.
      if (!teamEditable(t)) return;
      const plan = materializedTeamPlan(t);
      mut(plan);
      t.plan = plan;
      saveTeams(next);
    },
    [shownTeamId, saveTeams],
  );

  /** …and the CUSTOM scratch's: same door, session-held target. */
  const patchCustomPlan = useCallback((mut: (p: TeamPlan) => void) => {
    const next = structuredClone(session.customPlan);
    mut(next);
    session.customPlan = next;
    setCustomPlan(next);
  }, []);

  /** The plan on screen's write path — the saved team's or the scratch's.
   *  Every member edit goes through here rather than choosing between the two
   *  at each call site, which is how one of them ended up written and the
   *  other forgotten. */
  const patchShownPlan = useCallback(
    (mut: (p: TeamPlan) => void) => {
      (shownTeamId == null ? patchCustomPlan : patchTeamPlan)(mut);
    },
    [shownTeamId, patchCustomPlan, patchTeamPlan],
  );

  /** THE place write path for the subject on screen: a stored team's
   *  `battle.place` — so editing Where in the Optimizer moves where the team
   *  RUNS — or the scratch's session place. */
  const setShownPlace = useCallback(
    (place: FightPlace | null) => {
      if (shownTeamId == null) {
        session.customPlace = place;
        setCustomPlace(place);
        return;
      }
      const account = session.data;
      if (!account) return;
      const next = structuredClone(account.teams);
      const team = next.teams[shownTeamId];
      // WHERE the team fights is part of what the team IS, so a locked one
      // refuses this the same way it refuses a plan edit.
      if (!teamEditable(team)) return;
      team.battle = { ...team.battle, place };
      saveTeams(next);
    },
    [shownTeamId, saveTeams],
  );

  /**
   * Aim a team at a fight: the WHOLE shared scenario — enemy, context and
   * place — written together to ONE subject named by the caller.
   *
   * Takes the settings DOCUMENT the shared cards edit, and reads the same
   * three slices off it that `TeamMode`'s own `adoptScenario` does. The
   * context is not optional bookkeeping: `setPlace` writes `context.area`
   * from the place ("the area follows the place — they can never disagree"),
   * so a writer that saved the enemy alone left the team's shared area naming
   * the PREVIOUS place, and `mergeTeamContext` then laid that stale area over
   * every linked member's run.
   *
   * Addressed by `teamId` rather than by what is on screen, unlike
   * `patchShownPlan`/`setShownPlace` beside it. The archive seed changes the
   * membership and the aim in one action, and the membership write can move
   * the subject (a named team forks); a writer that read `shownTeamId` would
   * be a render behind and aim the team that was just left.
   *
   * The halves land in their two stores, the split the whole app makes:
   * a plan holds the enemy MINUS the place, and `Team.battle.place` is the
   * one store for where a team fights.
   */
  const writeSharedScenario = useCallback(
    (teamId: string | null, scenario: OptimizerSettings) => {
      const place = scenario.damage.enemy.place;
      if (teamId == null) {
        const plan = structuredClone(session.customPlan);
        layScenarioOnPlan(plan, scenario);
        session.customPlan = plan;
        setCustomPlan(plan);
        session.customPlace = place;
        setCustomPlace(place);
        return;
      }
      const account = session.data;
      if (!account) return;
      const next = structuredClone(account.teams);
      const team = next.teams[teamId];
      // A LOCKED team refuses this exactly as it refuses a plan or place
      // edit through any other door.
      if (!teamEditable(team)) return;
      const plan = materializedTeamPlan(team);
      layScenarioOnPlan(plan, scenario);
      team.plan = plan;
      team.battle = { ...team.battle, place };
      saveTeams(next);
    },
    [saveTeams],
  );

  /**
   * The live settings document for a champion: the shown team's copy of her
   * setup, or — outside Team mode, or for a champion who is not a member —
   * her own.
   *
   * A member whose team holds no copy yet (a plan stored before the team held
   * one) is SEEDED from hers and written back on the spot, so the team
   * converts itself the first time it is opened. Seeding on first read rather
   * than on first edit is deliberate: an unedited team must run exactly what
   * its tabs just showed, and leaving the copy null until an edit would have
   * left it reading her live document in between — the bug this replaces.
   *
   * Returns the STORED object by identity when there is one, never a clone:
   * `settingsOwner` compares against it (`session.settingsDoc`) to know whose
   * settings React is holding.
   */
  const loadMemberDoc = useCallback(
    (heroId: number, own: OptimizerSettings): OptimizerSettings => {
      const member = shownPlan.members.find((m) => m.heroId === heroId);
      if (!member) return own;
      // A member on a NAMED config runs that config, so her tabs must show it
      // — through the SAME door the run reads (`teamMemberSettings`), or the
      // panels would render her team copy while the queue optimized the
      // preset, and every edit she made would land on a document nothing ran.
      if (member.presetId != null) return teamMemberSettings(member, own, presets);
      if (member.settings) return member.settings;
      const seeded = structuredClone(own);
      patchShownPlan((p) => {
        const t = p.members.find((m) => m.heroId === heroId);
        // Seeded from HER document, so a team built out of champions you have
        // already tuned starts where they were rather than at the factory.
        if (t && !t.settings) t.settings = seeded;
        // …and the team's own pool from its first seeded member, once.
        seedSharedPool(p);
      });
      return seeded;
    },
    [shownPlan, patchShownPlan, presets],
  );

  /** WHERE a membership edit landed, and what it landed on — `setMembers`'s
   *  answer, because the subject can MOVE under it: a named team forks to the
   *  scratch, and narrowing below two ends any team. A caller that writes more
   *  than the membership (the archive seed writes the shared enemy too) must
   *  write to the subject that came back, never to the one its own closure
   *  captured before the call — both `shownTeamId` and `shownPlan` are a
   *  render behind at that point.
   *
   *  null = nothing happened: the user answered no, or the team refused. */
  type SeededSubject = { teamId: string | null; plan: TeamPlan };

  /** Set the members of the plan on screen — THE membership write path now
   *  that the champion picker does the picking (the
   *  Members card is gone, and choosing champions is choosing the team).
   *
   *  A SAVED team is never edited by this gesture. Picking champions while
   *  one is on screen FORKS it into the ad-hoc scratch, seeded from what
   *  the team had — the saved team keeps its
   *  membership, and "Save as team…" is how the fork becomes durable. That
   *  is why the picker needs no confirm: nothing saved can be lost by it.
   *
   *  Ticked-but-already-there is a no-op, and the members already in the
   *  plan open ticked — so unticking one REMOVES it, and the picker reads
   *  as "who is on screen" rather than as a one-way add. Existing order is
   *  preserved for those that stay; newcomers land at the back — unless the
   *  caller passes `ranked`: a squad seeded from a battle is ranked exactly
   *  as `ids` fielded it, whoever was on screen before (`planMembersFor`).
   *  `alreadyAsked`: the caller has put its own question already, so the
   *  narrowing one is not asked a second time. */
  const setMembers = useCallback(
    async (
      ids: number[],
      { alreadyAsked = false, ranked = false }: { alreadyAsked?: boolean; ranked?: boolean } = {},
    ): Promise<SeededSubject | null> => {
      // Narrowing an ad-hoc draft to one champion DESTROYS it — the same act
      // as picking "Single champion" in the team picker, reached a different
      // way, so it asks the same question. A stored
      // team never asks: neither a NAMED one nor an UNNAMED one is at risk,
      // because narrowing either to fewer than two leaves the stored team
      // exactly as it was and moves the SUBJECT to the scratch instead.
      const had = shownPlan.members.length;
      if (
        !alreadyAsked &&
        shownTeamId == null &&
        had >= TEAM_MIN_MEMBERS &&
        ids.length < TEAM_MIN_MEMBERS &&
        !(await confirm({
          title: t("optimizer.discardAdHocTitle"),
          // One WHOLE sentence per case: what the champions make way FOR is
          // a phrase in the middle of it, never a fragment slotted in.
          detail:
            ids.length === 1
              ? t("optimizer.narrowToOneDetail", { had })
              : t("optimizer.narrowToNoneDetail", { had }),
          action: t("optimizer.discard"),
          alt: { label: t("optimizer.saveAsTeam"), onPick: () => setNamingTeam({ kind: "draft" }) },
        }))
      )
        return null;
      const apply = (p: TeamPlan) => {
        p.members = planMembersFor(p.members, ids, ranked);
        endTeamIfSolo(p);
      };
      if (shownTeamId == null) {
        patchCustomPlan(apply);
        return { teamId: null, plan: session.customPlan };
      }
      const account = session.data;
      const team = account?.teams.teams[shownTeamId];
      if (!account || !team) return null;
      // A LOCKED team is never CHANGED by a membership edit — and it is
      // not refused one either ("why the fuck does
      // locking a team disable the OK button?"). Ticking champions while a
      // locked team is up is not an attempt to edit it: it is picking who
      // to work on next, and the fork below already answers that without
      // touching the team. The lock protects the TEAM, not the user's way
      // out of it.
      //
      // It used to `return null` here, which refused with no dialog and no
      // message — a press that looked live and did nothing. The fork branch
      // below has handled `!teamEditable` all along; this was dead-ending a
      // case the next line does properly.
      // A NAMED team is never changed by a membership edit here (settling a day of back and forth): a name is a promise,
      // so the edit FORKS — the scratch is seeded from the team (its shared
      // scenario and the rest of the plan come along; only the membership is
      // the user's edit), takes the edit, and becomes the subject. Optimize
      // then stores that draft as an UNNAMED team beside the named one,
      // which is untouched. The Teams page's Add / Remove are the deliberate
      // way to change who is in a named team.
      // NARROWING BELOW TWO ends the team, whatever kind it is:
      // one champion is not a team, so the page must come back
      // to single-champion mode with her selected — that is what picking one
      // champion MEANS. Editing an unnamed team in place could not do that:
      // it stayed the subject, and `isTeam` reads a picked team as a team
      // however few members are left, so the page sat in team mode over a
      // one-member team. So the subject moves to the scratch, seeded from
      // the plan, and the stored team keeps the membership it had — the
      // narrowing is a change of subject, never a deletion.
      if (!team.unnamed || ids.length < TEAM_MIN_MEMBERS || !teamEditable(team)) {
        const forked = structuredClone(materializedTeamPlan(team));
        apply(forked);
        // A draft is a plan with no team behind it, so it cannot say who a
        // member not on this account IS: she stays with the team.
        forked.members = forked.members.filter((m) => !isAbsentId(m.heroId));
        // NARROWING BELOW TWO GIVES HER BACK HER OWN DOCUMENT.
        // A fork keeps the team's copy of every member's
        // setup, which is right while the fork is still a team — the draft
        // is that team continued. It is wrong for the one gesture that ENDS
        // the team: leaving it means working on her, and "her" is the
        // champion as her own document has her, not as this team had her
        // tuned. With no member row, `loadMemberDoc` reads her document.
        //
        // The shared halves go with them, for the same reason: a lone
        // champion has nobody to share an enemy or a pool with. `apply`
        // above already ended it (`endTeamIfSolo`); the absent filter can
        // only narrow further, so it asks again.
        endTeamIfSolo(forked);
        session.customPlan = forked;
        setCustomPlan(forked);
        // The PLACE comes along too, exactly as `convertToScratch` carries it
        // (taking a champion out of a named team lost
        // the picked enemy). The place is the TEAM's, never the plan's, so a
        // fork that copies only the plan reads `customPlace` the moment the
        // subject changes — the scratch's, which is usually null. And a null
        // place is not merely a blank row: `sharedScenarioOf` hands back no
        // shared enemy at all when the plan has none and the place is null,
        // so the whole Enemy card emptied. A draft forked from a team fights
        // where the team fought, or it is not the same team.
        session.customPlace = structuredClone(team.battle.place);
        setCustomPlace(session.customPlace);
        setTeamId(null);
        return { teamId: null, plan: forked };
      }
      // An UNNAMED team is scratch that happens to be stored, so it takes
      // the edit itself — through the ONE membership write, so the Teams
      // page's snapshot list moves with the plan, and its queue entry (which
      // reads the stored plan) runs the newcomer next time without being
      // touched. Forking here was the inconsistency: it made a second
      // unnamed team beside the first for every tweak.
      // A COPY of the plan takes the edit: `materializedTeamPlan` hands back
      // the stored plan itself, which this render and the queue's drive
      // loop both hold — nothing may move under them before the save lands.
      const plan = structuredClone(materializedTeamPlan(team));
      apply(plan);
      const edited = withTeamMembers(
        { ...team, plan },
        plan.members.map((m) => m.heroId),
        champIndex(account.champions),
        // Ranked: the field order follows `ids` too, not the arrangement the
        // team had.
        { ranked },
      );
      saveTeams({ ...account.teams, teams: { ...account.teams.teams, [shownTeamId]: edited } });
      return { teamId: shownTeamId, plan };
    },
    [shownTeamId, shownPlan, confirm, patchCustomPlan, saveTeams, t],
  );
  /** Who a member not on this account is, as a face (`Team.absent`). */
  const absentFace = (heroId: number): RosterChamp | ArtFace | null =>
    absentFaceOf(shownTeam, heroId, heroOf);
  /** `to` takes `from`'s place and her setup — in the stored team, snapshot
   *  and all, or in the draft's plan. A deliberate, named act, so unlike a
   *  ticked membership it changes a NAMED team in place; a locked one refuses. */
  const replaceMember = (from: number, to: number) => {
    if (shownTeamId == null)
      return patchCustomPlan((p) => Object.assign(p, withPlanMemberReplaced(p, from, to)));
    const account = session.data;
    const team = account?.teams.teams[shownTeamId];
    if (!account || !team || !teamEditable(team)) return;
    const champs = champIndex(account.champions);
    const next = replaceTeamMember({ ...team, plan: materializedTeamPlan(team) }, from, to, champs);
    saveTeams({ ...account.teams, teams: { ...account.teams.teams, [shownTeamId]: next } });
    if (championId === from) setSubject({ championId: to });
  };
  useEffect(() => {
    session.tab = tab;
    // Durable too: a restart that lands on Stats makes a restored team read
    // as forgotten, because the team's name only shows on Team setup.
    rememberUi({ lastTab: tab });
  }, [tab]);

  // A chip is BOTH a button and a drag source, so the drag must not start
  // until the pointer has actually travelled
  // (clicking a chip stopped selecting its champion — the sensor claimed the
  // pointer on mousedown and the click never landed). 4px is the same
  // threshold the roster rows drag on.
  const memberSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: CONTROLS.dragThreshold } }),
    useSensor(KeyboardSensor),
  );

  /** `heroId` takes `toHeroId`'s place in the top row — the one move the
   *  chips' drag and their menu's Move left / right make. A stored team
   *  moves in its FIELD order (`Team.order`, through `moveMember` like the
   *  Teams page); the scratch has none, so its plan's pick order moves. */
  const moveInField = useCallback(
    (heroId: number, toHeroId: number) => {
      if (shownTeamId == null) {
        patchCustomPlan((p) => moveMemberTo(p, heroId, toHeroId));
        return;
      }
      const account = session.data;
      const team = account?.teams.teams[shownTeamId];
      if (!account || !team || !teamEditable(team)) return;
      // A GAP index: one past the target when moving right.
      const order = teamMemberIds(team);
      const from = order.indexOf(heroId);
      const to = order.indexOf(toHeroId);
      if (from < 0 || to < 0) return;
      const next = structuredClone(account.teams);
      next.teams[shownTeamId].order = moveMember(order, fieldSize(team.battle.place), from, {
        zone: "gap",
        index: to > from ? to + 1 : to,
      });
      saveTeams(next);
    },
    [shownTeamId, patchCustomPlan, saveTeams],
  );

  /** Dragging a chip changes the team's FIELD order (`Team.order`, through
   *  `moveMember` like the Teams page) — left to right, the first fielded
   *  member leads. The run order is the queue's. Unlike picking champions
   *  this does not fork a saved team. The unsaved scratch has no field, so
   *  there it moves its plan's pick order. */
  const onMemberDragEnd = useCallback(
    (e: DragEndEvent) => {
      const over = e.over?.id;
      if (over == null || e.active.id === over) return;
      // The drop-to-delete bar: "Take out of team", through the ONE
      // membership door its menu row uses.
      if (isBin(e.over)) {
        const out = Number(e.active.id);
        void setMembers(shownPlan.members.filter((m) => m.heroId !== out).map((m) => m.heroId));
        return;
      }
      moveInField(Number(e.active.id), Number(over));
    },
    [moveInField, setMembers, shownPlan.members],
  );

  /** The Custom scratch becomes a stored team under `name` — the queue only
   *  ever reads stored teams, so cueing a one-shot goes through here (with
   *  the autosave name), and Save as team is the same act with a hand-given
   *  one. Selects the new team and resets the scratch for the next one-shot.
   *  Null when there is nothing to keep. */
  // What the sweep below reads at the moment it runs — the cap from Settings
  // and the teams that wear a team — through a ref, so the callback needs
  // no dependency on either and stays stable for the dialogs that hold it.
  const sweepRef = useRef({ config });
  useEffect(() => {
    sweepRef.current = { config };
  }, [config]);
  /** The naming dialog's one verb: on an UNNAMED stored team it names THAT
   *  team (clearing the flag, which is what stops it expiring); on the
   *  scratch it is "Save as team…" — keeps the draft under the given name.
   *  The Teams page's rename dialog does the same for the first case. */
  const keepCustomAsTeam = useCallback(
    (name: string, unnamed: boolean, group: string | null = null): string | null => {
      const account = session.data;
      // A TEAM IS TWO OR MORE CHAMPIONS — the same
      // threshold `isTeam` uses, enforced at the one place teams are born so
      // no press can talk its way past it. One champion is single-champion
      // mode: her run is a `single` entry, and storing her as a team of one
      // put a thing on the Teams page that is not a team.
      if (!account || session.customPlan.members.length < TEAM_MIN_MEMBERS) return null;
      const id = crypto.randomUUID();
      const plan = structuredClone(session.customPlan);
      // The team is born WITH a snapshot per member — what she wears at the
      // press (an ad-hoc team used to land on the
      // Teams page with no champion in it at all). Whether its runs then
      // rewrite that snapshot is the plan's own switch — carried over from
      // the scratch, where it starts ON (`defaultAdHocPlan`): the press
      // is the request.
      const born = withTeamMembers(
        newTeam(name, account.teams, { unnamed, plan, place: session.customPlace, group }),
        plan.members.map((m) => m.heroId),
        champIndex(account.champions),
      );
      let next: Teams = {
        ...account.teams,
        order: [...account.teams.order, id],
        teams: { ...account.teams.teams, [id]: born },
      };
      // Storing an unnamed team is when the old unused ones go:
      // the new one is the subject and always stays; a team
      // with a queue entry or a team wearing it stays too; beyond the
      // newest N the rest are dropped without asking — they were never
      // named, and their runs are in the history.
      if (unnamed) {
        const { config: cfg } = sweepRef.current;
        const inQueue = new Set(
          queueSession.queue.entries.flatMap((e) => (e.kind === "team" ? [e.teamId] : [])),
        );
        // A draft someone gave a battle plan is a fight now, not scratch.
        const worn = new Set(
          Object.entries(next.teams).flatMap(([tid, tm]) => (tm.battle.plan.length ? [tid] : [])),
        );
        next = sweepUnnamedTeams(
          next,
          cfg?.optimizer.unnamed_teams_kept ?? DEFAULT_UNNAMED_TEAMS_KEPT,
          (teamId) => teamId === id || inQueue.has(teamId) || worn.has(teamId),
        );
      }
      saveTeams(next);
      session.customPlan = defaultAdHocPlan();
      setCustomPlan(session.customPlan);
      session.customPlace = null;
      setCustomPlace(null);
      setTeamId(id);
      return id;
    },
    [saveTeams],
  );

  /** KEEP A PICKED SQUAD as a team — the one standing in the game, or the one
   *  that fought a past battle. Not `keepCustomAsTeam`: that one is about the
   *  DRAFT (`session.customPlan`), which is a different squad entirely.
   *
   *  A past battle brings its own place and the build each champion wore that
   *  day; the live squad brings neither, so it is saved as it stands. */
  const saveSquadAsTeam = useCallback(
    async (
      name: string,
      what: { members: number[]; pick?: FightSeedPick },
      group: string | null = null,
    ) => {
      const account = session.data;
      if (!account) return;
      // Built, geared and aimed by the one "Save as team" every screen shares.
      const kept = await teamsWithKeptSquad(
        account,
        name,
        {
          members: what.members,
          place: placeOfStageId(what.pick?.stageId ?? 0),
          gear: what.pick?.gear,
          fightKey: what.pick?.key,
          group,
        },
        config,
        heroOf,
      );
      if (kept) saveTeams(kept.teams);
    },
    [saveTeams, config, heroOf],
  );

  const nameTeam = useCallback(
    (name: string, group: string | null = null) => {
      const account = session.data;
      const team = shownTeamId != null ? account?.teams.teams[shownTeamId] : undefined;
      if (account && shownTeamId != null && team?.unnamed) {
        // Naming an unnamed team files it too, when a group was picked.
        const named = withTeamName(team, name);
        saveTeams({
          ...account.teams,
          teams: {
            ...account.teams.teams,
            [shownTeamId]: group != null ? { ...named, group } : named,
          },
        });
        return;
      }
      keepCustomAsTeam(name, false, group);
    },
    [shownTeamId, saveTeams, keepCustomAsTeam],
  );

  // Render-fresh inputs for the queue's drive loop: it runs for minutes and
  // outlives renders, so everything volatile is read through a ref — a
  // closure captured at start must never see a stale config or an offline
  // flag from an hour ago.
  const liveCtxRef = useRef({ config, online, holdLiveSync });
  /** What ▶ calls before it starts the queue: keeps the draft, if there is one
   *  (`QueueCtx.keepDraft`). Set by the render that knows the subject. */
  const keepDraftRef = useRef<() => string | null>(() => null);
  /** `QueueCtx.removeRow`, set by the render that knows the subject. */
  const removeRowRef = useRef<(entryId: string) => void>(removeEntry);
  /** The group the user picked on the Run card's Into, for the subject it was
   *  picked for — a pick belongs to ONE subject, so the next subject starts
   *  from its default again. */
  const [intoPick, setIntoPick] = useState<{ key: string; group: GroupId } | null>(null);
  useEffect(() => {
    liveCtxRef.current = { config, online, holdLiveSync };
  }, [config, online, holdLiveSync]);
  // The live-search watcher needs the converge timer / auto-finish knobs
  // even when nothing started it from this page (an orphan search adopted
  // after a webview reload).
  useEffect(() => {
    adoptOptimizerCfg(config?.optimizer);
  }, [config]);
  // An ORPHAN search that auto-finishes must tag the page session before
  // its done-event adopts the result — the calm "finished" reading.
  useEffect(() => {
    searchWatchHooks.onOrphanAutoFinish = () => {
      session.stoppedConverged = true;
    };
    return () => {
      searchWatchHooks.onOrphanAutoFinish = null;
    };
  }, []);
  // …and a tag or team write from another cache (Settings switching
  // auto-tagging on, the Gear screen tagging pieces, the Teams page
  // editing a team) has ALREADY landed in the session — the module-level
  // listeners above run first — so the page only has to show it.
  useEffect(
    () =>
      onTagsSaved((accountId) => {
        if (session.data?.accountId === accountId) setData(session.data);
      }),
    [],
  );
  useEffect(
    () =>
      onTeamsSaved((accountId) => {
        if (session.data?.accountId === accountId) setData(session.data);
      }),
    [],
  );

  /** Puts a stored/saved run on screen as THE outcome — the one door for a
   *  result that didn't just finish (restored after an app restart, or
   *  re-opened from a saved config). Everything Results reads comes from the
   *  record, never from the live settings, so a restored result renders
   *  exactly as it did when it was produced. */
  const showSavedRun = useCallback((run: SavedRun) => {
    const restored: SolverOutcome = {
      builds: run.builds,
      evaluated: 0,
      checked: 0,
      complete: run.complete,
      // A run stored before coverage was recorded knows none: a complete run
      // settled everything by definition, and for the rest the note falls
      // back to what it always said rather than claiming a measured 0%.
      covered: run.complete ? 1 : (run.covered ?? Number.NaN),
      reduction: [],
    };
    session.outcome = restored;
    session.outcomeChampion = run.championId;
    session.outcomeSettings = run.settings;
    session.currentDamage = run.currentDamage;
    session.currentScore = run.currentScore;
    session.currentSetAxes = run.currentSetAxes ?? null;
    session.potentials = run.potentials;
    session.stoppedConverged = run.stoppedConverged;
    session.outcomeMeta = {
      finishedMs: run.finishedMs,
      elapsedSeconds: run.elapsedSeconds,
      gearChangedMs: run.gearChangedMs,
      inputDigest: run.inputDigest,
      poolPieces: run.poolPieces,
      teamBounds: run.teamBounds,
    };
    setOutcome(restored);
    setOutcomeSettings(run.settings);
    setCurrentDamage(run.currentDamage);
    setCurrentScore(run.currentScore);
    setOutcomeMeta(session.outcomeMeta);
    setRunSeconds(run.elapsedSeconds);
  }, []);

  /** A live run's best-so-far on screen: the page's outcome is now hers. */
  const showLiveTop = useCallback((top: LiveTop) => {
    session.outcome = top.outcome;
    session.outcomeChampion = top.championId;
    session.outcomeSettings = top.settings;
    session.currentDamage = top.currentDamage;
    session.currentScore = top.currentScore;
    session.currentSetAxes = top.currentSetAxes;
    session.potentials = top.potentials;
    setOutcomeSettings(top.settings);
    setOutcome(top.outcome);
    setCurrentDamage(top.currentDamage);
    setCurrentScore(top.currentScore);
  }, []);

  // What the queue's drive loop needs from this page — every search runs
  // through the queue now, so this is THE run context.
  const queueCtx = useMemo<QueueCtx>(
    () => ({
      accountId: data?.accountId ?? "",
      data: () => session.data,
      t,
      optimizerCfg: () => liveCtxRef.current.config?.optimizer,
      // Her own setup, which a row cued from it reads when it runs — this
      // page's map first, then the shared one every account loader fills.
      settingsOf: (heroId) =>
        session.settings.get(heroId) ?? settingsFor(heroId, liveCtxRef.current.config),
      saveTags,
      saveTeams,
      online: () => liveCtxRef.current.online,
      // Read through the ref for the same reason `online` is: the drive loop
      // outlives renders, and a hold released through a stale closure would
      // leave the poll parked for the rest of the session.
      holdLiveSync: (key, held) => liveCtxRef.current.holdLiveSync(key, held),
      heroName: (heroId) =>
        champDisplayName(
          session.data?.champions.find((c) => c.id === heroId),
          heroOf,
          t,
        ),
      manualBusy: () => searchWatch.live && searchWatch.orphan,
      // A finished subject keeps the page's caches in step: the account's
      // last-run map (so re-picking the champion shows it), the run history
      // (every run that was let run joins), and — when this champion is the
      // one on screen — the outcome itself.
      onRunRecorded: (heroId, run, partOfTeam) => {
        // Her run is over: its best-so-far is no longer what a switch shows.
        if (session.liveTop?.championId === heroId) session.liveTop = null;
        const account = session.data;
        if (account) account.runs.set(heroId, run);
        // A TEAM MEMBER's run is saved for her champion like any other, but
        // does NOT list on its own — the team lists
        // as one row when its last member is done.
        if (!partOfTeam) recordHistory(run);
        if (heroId === session.championId) showSavedRun(run);
      },
      onTeamRecorded: (team, runs) => recordTeamHistory(team, runs),
      keepDraft: () => keepDraftRef.current(),
      removeRow: (entryId) => removeRowRef.current(entryId),
    }),
    [
      data?.accountId,
      saveTags,
      saveTeams,
      heroOf,
      recordHistory,
      recordTeamHistory,
      showSavedRun,
      t,
    ],
  );
  // The one ctx a press from outside the page (an agent tool) runs through.
  useEffect(() => registerQueueCtx(queueCtx), [queueCtx]);
  /** Some queued champion's table can show the From column: the Results
   *  tab counts it in its one-line decision for every champion. */
  const queueAlternatives = useQueueSelect(() => queueHasAlternatives(queueCtx));

  // Load the champion's settings when the selection changes (unknown champs
  // start from factory defaults) and remember the pick per account. The
  // champion's LAST finished run comes back with them (persisted per
  // champion) — switching away and back, or restarting the app, must not
  // lose results that cost minutes of search.
  useEffect(() => {
    session.championId = championId;
    if (championId == null) return;
    // Synchronous by design: `session` (a module-level cache that outlives the
    // page, so a sidebar switch does not refetch or lose a running search) is
    // the source of truth here, and React state is its view. Selecting a
    // champion must swap the whole view — settings AND the outcome — in one
    // pass; deriving instead would mean threading the champion id through
    // every one of the ~30 pieces of state this page holds.
    // The settings and the outcome below are ONE view swap, not a chain: both
    // read the same `session` entry for the champion just selected, and a
    // render showing the new champion's settings beside the old one's results
    // would be wrong in a way the user can see.
    // The map is filled for a champion who has none stored, so `session` can
    // answer "whose settings are these?" by identity — that is what
    // `settingsOwner` reads, and an unstored champion must not look like a
    // champion whose settings have not loaded yet.
    let own = session.settings.get(championId);
    if (own == null) {
      own = freshSettings();
      setOwnSettings(championId, own);
    }
    // While a TEAM is shown, the live document is the team's copy of this
    // member's setup, not her own — and a member
    // whose team has no copy yet gets one seeded from hers, written back
    // right here so the team converts itself the first time it is opened
    // rather than on the first edit (an unedited team must run what its tabs
    // showed). `loadMemberDoc` is the one door for both.
    const entry = loadMemberDoc(championId, own);
    session.settingsDoc = entry;
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-you-might-not-need-an-effect/no-derived-state -- loaded from the store on a champion switch, not derived
    setSettings(entry);

    if (session.data) {
      session.data.lastChampionId = championId;
      session.data.subjectEmpty = false;
      saveUi(session.data);
    }
    // A live run owns the screen — but only on ITS OWN champion, which is
    // what `running` already means (it is derived from `runningChampion`).
    // Its last best-so-far shows at once; the next top event updates it.
    if (running) {
      const top = session.liveTop;
      if (top?.championId === championId && session.outcomeChampion !== championId)
        // eslint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- the held best-so-far, read on a champion switch
        showLiveTop(top);
      return;
    }
    // Already showing this champion's run (session survives tab switches).
    if (session.outcome != null && session.outcomeChampion === championId) return;
    const stored = session.data?.runs.get(championId);
    if (stored) {
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- a stored run read on a champion switch
      showSavedRun(stored);
    } else {
      // No stored run for this champion — the previous champion's results
      // must not linger behind the new selection (the builds table already
      // filters by champion, but the provenance line and score mode would
      // otherwise still describe the run we navigated away from).
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-chain-state-updates -- the champion switch is the event
      clearOutcome();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [championId, shownTeamId, loadMemberDoc, showSavedRun, showLiveTop, clearOutcome]);

  /**
   * The settings the PANELS render — hers, with whatever the team shares laid
   * on top. The same overlay the run applies (`mergeTeamSettings`, called by
   * the queue too), so a linked member's Enemy and Aura cards state the fight
   * that will actually be run.
   *
   * They used to state her private document while the run used the team's and
   * discarded the card — the link's own tip admitted it ("whatever this card
   * says"). Merging for display is half the fix; `changeSettings` routing the
   * edit back to the team is the other half, and together they are what makes
   * every linked member ONE fight rather than three that agree at pick time.
   *
   * So everything that means "the setup on screen" reads THIS, never the bare
   * `settings`: the pool preview, the ceilings, the skill profiles and effect
   * rows, a document handed to `changeSettings`, a panel preset's slice. The
   * bare copy's shared halves can be stale (Team setup moved the team's enemy
   * since she was last edited), and a read from it shows or writes a fight
   * the run will not have. `settings` stays the persisted half only: the
   * cue's frozen panels (the queue lays the overlay on itself) and a saved
   * config (its dirty dot compares the same copy).
   */
  const shownSettings = useMemo(
    () => mergeTeamSettings(settings, sharedPlan, teamLinks),
    [settings, sharedPlan, teamLinks],
  );

  /** Guard a WHOLESALE settings rewrite — a panel Reset, a preset load, a
   *  copy from another champion — against clobbering the team.
   *
   *  Those three build their result from `settings` and hand it to
   *  `changeSettings`, which routes a linked card's half to the TEAM
   *  document. Unguarded, a Reset on one member's Scenario tab wiped the
   *  whole team's shared aura and enemy from a button whose confirmation
   *  named a panel. A linked card is the team's, not hers: it is edited on
   *  Team setup, or here after clicking unlink — which is also why the card
   *  itself is read-only while linked.
   *
   *  Not applied to an ordinary field edit: that is the user typing INTO a
   *  linked card on purpose, and sharing it is the link doing its job. */
  const rewriteSettings = useCallback(
    // The SAME merge `shownSettings` renders from, applied for the opposite
    // reason: laying the team's halves back on makes them identical to what
    // it already holds, so `teamEditScope` sees no edit there and routes
    // nothing. The UNLINKED halves are rewritten exactly as before, which is
    // the whole point of the two links being separate questions.
    (next: OptimizerSettings) => mergeTeamSettings(next, sharedPlan, teamLinks),
    [sharedPlan, teamLinks],
  );

  /**
   * What a champion's run WAS SCORED WITH — the provenance a finished run
   * stores, and the side `settingsMovedOn` compares the live panels against.
   *
   * It has to answer the way `resolveSettings` does, because that is what the
   * queue actually ran: a team member's setup is the TEAM's copy of her with
   * the shared cards laid over it, never her bare document. Storing the bare
   * one made every linked member's run read as stale the instant it landed —
   * the two differed by exactly the overlay the run itself had applied.
   *
   * The champion on screen answers from `shownSettings`, which is that same
   * merge already computed for her panels.
   */
  const ranWithSettings = useCallback(
    (heroId: number): OptimizerSettings => {
      if (heroId === championId) return shownSettings;
      const own = session.settings.get(heroId) ?? freshSettings();
      // The queue's own call (`resolveSettings` makes it): only a MEMBER
      // takes the overlay, and only on the links she has.
      return memberRunSettings(shownPlan, shownPlace, heroId, own, presets);
    },
    [championId, shownSettings, shownPlan, shownPlace, presets, freshSettings],
  );
  /** …reachable from `adoptResult`, which is deliberately dependency-light
   *  (it reads `session`, which outlives the page) — the same ref pattern
   *  `freshSettingsRef` uses, and for the same reason. */
  const ranWithSettingsRef = useRef(ranWithSettings);
  useEffect(() => {
    ranWithSettingsRef.current = ranWithSettings;
  }, [ranWithSettings]);

  /** THE TEAM THE CHAMPION ON SCREEN IS OPTIMIZED IN, for a Min or Max that
   *  names a team-mate (F16): her team-mates, which relations stand, and
   *  where each team-mate's number comes from — the queue's own reading
   *  (`teamRelationWorld`), so the field says what the run will do. Null
   *  when she is optimized alone: the relation is not offered. Read each
   *  render, after the queue's tick, so a finished team-mate shows at once. */
  const relationView = ((): RelationView | null => {
    if (!isTeam || championId == null || !data) return null;
    if (!shownPlan.members.some((m) => m.heroId === championId)) return null;
    const entry =
      shownTeamId == null
        ? null
        : (queueSession.queue.entries.find(
            (e): e is QueueTeam => e.kind === "team" && e.teamId === shownTeamId,
          ) ?? null);
    const { statuses, world } = teamRelationWorld({
      entry,
      plan: shownPlan,
      data,
      settingsOf: ranWithSettings,
    });
    const champs = champIndex(data.champions);
    const nameOf = (id: number) => teamMemberName(shownTeam, id, champs.get(id), heroOf, t);
    const faceOf = (id: number) => {
      const c = champs.get(id);
      return c ? rosterRowOf(c, heroOf) : null;
    };
    const owner = championId;
    return {
      owner,
      ownerName: nameOf(owner),
      teamName: shownTeam?.name ?? t("teamMode.adHocTeam"),
      mates: shownPlan.members
        .filter((m) => m.heroId !== owner && memberPresent(m.heroId, shownPlan.members, champs))
        .map((m) => ({ heroId: m.heroId, name: nameOf(m.heroId), face: faceOf(m.heroId) })),
      nameOf,
      faceOf,
      status: (axis, kind) => statuses.get(relationKey(owner, axis, kind)) ?? { k: "gone" },
      world,
    };
  })();

  /**
   * Persist a settings edit — to the SHOWN TEAM'S copy of this member's setup,
   * or to the champion's own document when no team is on screen; and, for the
   * two shared cards of a linked member, onto the team's shared scenario.
   *
   * Three destinations, one gesture, because a team is a document rather than
   * a view onto the roster:
   *
   *  - the SHARED Aura and Gear pool cards of a linked member (`teamEditScope`
   *    ∩ the links) go to the plan's `context`/`pool`, which every linked
   *    member reads — one document, not three that happen to match. The
   *    Enemy card and the place are never written here (see below);
   *  - everything else a MEMBER edits — her stats, sets, slots, glyphs, pool,
   *    masteries, blessing, relic, form — goes to the team's copy of her
   *    setup, and to nothing else. Tuning her here does not reach her own
   *    document, another team's copy of her, or single-champion mode;
   *  - outside Team mode it is her own document, exactly as before.
   *
   * That last split is the fix: her setup used to be read live from her own
   * document at run time, so a team never kept one and re-tuning her anywhere
   * silently re-tuned every team she sat in.
   *
   * Only the CHAMPION's own document is debounced. A plan write already goes
   * through the teams write path (page cache first, one store write), and the
   * two must not share a timer — the plan edit would then be the one dropped
   * when both fire from the same gesture.
   */
  const changeSettings = useCallback(
    (next: OptimizerSettings) => {
      // A LOCKED team refuses this the same way it refuses a plan or place
      // edit: nothing of a locked team is editable unless the lock is taken
      // off. It has to be the FIRST thing here, not a
      // check inside the write below — the plan write would refuse while
      // `setSettings` still showed the edit, so a locked member's tuning
      // looked applied, went to neither the team nor her own document, and
      // was gone on the next reload.
      if (settingsLocked) return;
      // A form change through ANY door keeps the per-form skill memory: the
      // form button flips it, and so does picking the other form's skill in
      // the Damage row's picker (which lists both kits). Remembering the
      // form being LEFT is what brings its pick back on the way home — the
      // arriving form's pick is whatever the caller decided, so it is not
      // touched here.
      if (championId != null && shownSettings.form !== next.form) {
        const account = session.data;
        if (account) {
          const key = String(championId);
          account.formSkills = {
            ...account.formSkills,
            [key]: {
              ...(account.formSkills[key] ?? {}),
              [String(shownSettings.form)]: shownSettings.damage.skillTypeId,
            },
          };
          saveUi(account);
        }
      }
      const scope = teamEditScope(shownSettings, next);
      // NO ENEMY HERE, and so no place (a team at
      // Live Arena fell back to Nowhere). A linked member's Enemy card is
      // read-only, so no edit made on her tabs can mean the team's enemy:
      // a difference there is a document built from her own STALE copy (a
      // pool toggle, a config load) echoing the place it last held. Where
      // the team fights moves only through its own Where row — Team setup
      // and the Teams page — never as a side effect of a settings write.
      const toTeam = {
        aura: scope.aura && teamLinks.aura,
        pool: scope.pool && teamLinks.pool,
      };
      const member = championId != null && planMember != null;
      if (toTeam.aura || toTeam.pool || member)
        patchShownPlan((p) => {
          // Each shared card is one slice, and lands whole: the Aura & area
          // card is the context, and the Gear pool is the pool minus the
          // Upgrades flags.
          if (toTeam.aura) p.context = structuredClone(next.context);
          if (toTeam.pool) p.pool = sharedPoolOf(structuredClone(next.pool));
          if (member) {
            const t = p.members.find((m) => m.heroId === championId);
            if (t) t.settings = structuredClone(next);
          }
        });
      setSettings(next);
      session.settingsDoc = next;
      if (championId == null || !data) return;
      // A team member's edit stops here: it landed on the team above, and
      // writing it to her own document as well is exactly the leak this
      // fixes — it would re-tune single-champion mode and every other team
      // she sits in.
      if (member) return;
      setOwnSettings(championId, next);
      pendingSaveRef.current = { accountId: data.accountId, championId, next };
      if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(flushSettingsSave, SAVE_DEBOUNCE_MS);
    },
    [
      championId,
      data,
      shownSettings,
      teamLinks,
      planMember,
      settingsLocked,
      patchShownPlan,
      flushSettingsSave,
    ],
  );

  /** The wearer avatars' pool verb on the Results tab.
   *  A build proposing a piece off someone you did not want
   *  touched is exactly when you want that champion excluded, and the avatar
   *  saying so is on screen — so the right-click offers the same list the
   *  Gear pool card's "N champions excluded" button edits.
   *
   *  Built HERE, not in the tab, because the list lives in the CURRENT
   *  champion's settings: the surfaces without a current search (the Gear
   *  page, the Teams page) pass nothing and simply do not show the item,
   *  rather than writing to whichever champion the Optimizer last loaded. */
  const protectGear = useMemo<ProtectGear>(
    () => ({
      // The ON-SCREEN document, never her own copy: for a linked member that
      // copy can be stale, and a write built from it carried its old shared
      // halves back onto the team.
      othersGear: shownSettings.pool.othersGear,
      isProtected: (heroId) => shownSettings.pool.excludedChampions.includes(heroId),
      setProtected: (heroId, on) => {
        const at = shownSettings.pool.excludedChampions.indexOf(heroId);
        if (on === at >= 0) return;
        const next = shownSettings.pool.excludedChampions.slice();
        if (on) next.push(heroId);
        else next.splice(at, 1);
        changeSettings({
          ...shownSettings,
          pool: { ...shownSettings.pool, excludedChampions: next },
        });
      },
    }),
    [shownSettings, changeSettings],
  );

  /** The wearer avatars' team verb: file the champion under the
   *  cursor into a team, existing or new.
   *
   *  Deliberately NOT the ad-hoc "store this team" path above — that one is
   *  the CURRENT PLAN becoming a team and enforces `TEAM_MIN_MEMBERS`. This
   *  is a champion joining a team one at a time, which is how the Teams
   *  page's own Add and the champion table's save already work, so it goes
   *  through the same `addTeamMembers` write and inherits the snapshot.
   *
   *  A team made here is NAMED (never `unnamed`): the user typed the name,
   *  and the unnamed sweep must not collect it. */
  const addToTeam = useMemo<AddToTeam | undefined>(() => {
    if (!data) return undefined;
    return {
      // What the submenu LISTS comes from the rendered account, so a team
      // made a moment ago is in it.
      teams: data.teams,
      add: (heroId, teamId, name, group) => {
        // The WRITE reads `session.data` — the live document `saveTeams`
        // itself writes through, so two adds in a row cannot race a stale
        // render and lose the first one.
        const account = session.data;
        if (!account) return;
        const current = account.teams;
        const existing = teamId != null ? current.teams[teamId] : undefined;
        const id = teamId ?? crypto.randomUUID();
        const team = addTeamMembers(
          existing ?? newTeam(name ?? t("champTable.defaultTeamName"), current, { group }),
          [heroId],
          champIndex(account.champions),
        );
        saveTeams({
          ...current,
          order: existing ? current.order : [...current.order, id],
          teams: { ...current.teams, [id]: team },
        });
      },
    };
  }, [data, saveTeams, t]);

  /** The equip dialog's "Save to team" tick — equipping a build onto a team
   *  MEMBER can record it as her saved gear in the same trip.
   *
   *  Only here, and only for a member: this is the screen where the team's
   *  saved gear is NOT in front of the user. The Teams screen shows it with
   *  Update beside every member, so an offer there would be a second way to
   *  do what the row already does.
   *
   *  Undefined for a champion in no team, for the Custom scratch (nothing
   *  stored to write into) and for a LOCKED team, whose write would be
   *  refused anyway — an offer that cannot be honoured is worse than none. */
  const saveToTeam = useMemo<EquipSaveToTeam | undefined>(() => {
    if (shownTeamId == null || planMember == null || shownTeamLocked) return undefined;
    const name = shownTeam?.name ?? t("teams.theTeamMid");
    return {
      name,
      holds: (gear) => teamHoldsGear(shownTeam, gear),
      save: (landed) => {
        // The WRITE reads `session.data`, like `addToTeam`'s: the live
        // document `saveTeams` writes through, so it cannot race a stale
        // render.
        const account = session.data;
        if (!account) return;
        const next = withRecordedGear(
          account.teams,
          shownTeamId,
          landed,
          pieceIndex(account.pieces),
        );
        if (next) saveTeams(next);
      },
    };
  }, [shownTeamId, shownTeam, planMember, shownTeamLocked, saveTeams, t]);

  /** Write ANOTHER champion's settings — the door for gestures that reach
   *  past the champion on screen (the team bar's form button, and Copy to…).
   *
   *  Deliberately NOT debounced: `changeSettings` coalesces a slider being
   *  dragged, but these write once per gesture and possibly to many
   *  champions at once, and one shared timer could only ever remember the
   *  last of them. Writes the live document too when the target happens to
   *  be the champion on screen, so the panels re-render.
   *
   *  Routed to the TEAM'S copy for a member of the plan on screen, exactly as
   *  `changeSettings` is: these gestures reach past the current champion, and
   *  the team bar's form button is one of them — flipping a member's form
   *  from the team must land on the team, not on her own document. */
  const changeSettingsOf = useCallback(
    (heroId: number, next: OptimizerSettings) => {
      if (!data) return;
      const member = shownPlan.members.some((m) => m.heroId === heroId);
      // A LOCKED team refuses a write aimed at ANY of its members, not just
      // the one on screen — this is the door "copy this panel to…" uses. It
      // has to refuse before the session doc is touched: `patchShownPlan`
      // would drop the plan write on its own, leaving the copy visible but
      // saved nowhere.
      if (member && shownTeamLocked) return;
      if (heroId === championId) session.settingsDoc = next;
      if (member) {
        patchShownPlan((p) => {
          const t = p.members.find((m) => m.heroId === heroId);
          if (t) t.settings = structuredClone(next);
        });
        if (heroId === championId) setSettings(next);
        return;
      }
      setOwnSettings(heroId, next);
      if (heroId === championId) setSettings(next);
      void api.storeSaveSettings(data.accountId, heroId, next).catch(() => {});
    },
    [championId, data, shownPlan, shownTeamLocked, patchShownPlan],
  );

  /** The settings of any champion AS THE SCREEN MEANS THEM: the shown team's
   *  copy for a member, her own document otherwise — the read half of
   *  `changeSettingsOf`, and the same split `loadMemberDoc` makes.
   *
   *  Her own document is the SEED only, for a member whose team holds no copy
   *  yet; `session.settings` lags by one render for the champion on screen,
   *  which is why hers comes from React's state. */
  const settingsOfChamp = useCallback(
    (heroId: number): OptimizerSettings => {
      // The champion on screen already HOLDS her team copy (the selection
      // effect loaded it into `settings`), so re-resolving her would be a
      // no-op at best and a stale read at worst — hers returns straight away
      // rather than paying a member lookup nothing then reads.
      if (heroId === championId) return settings;
      const own = session.settings.get(heroId) ?? defaultSettingsFor(config);
      const member = shownPlan.members.find((m) => m.heroId === heroId) ?? null;
      return teamMemberSettings(member, own, presets);
    },
    [championId, settings, config, shownPlan, presets],
  );

  /** Flip a champion between her metamorph forms. ONE implementation for
   *  both buttons that offer it (the subject bar's, and the team bar's per
   *  member), because the swap below is subtle enough that two copies would
   *  drift.
   *
   *  The picked skill is form-specific (a skill id belongs to one form's
   *  kit), so the switch SWAPS picks rather than dropping them: this form's
   *  pick is remembered, and the form being switched to gets back whatever
   *  was picked there last — its A1 (null) if nothing was (alt → base
   *  → alt used to lose the alt skill). */
  const toggleForm = useCallback(
    (heroId: number) => {
      const current = settingsOfChamp(heroId);
      const v = current.form === 2 ? 1 : 2;
      const account = session.data;
      let restored: number | null = null;
      if (account) {
        const key = String(heroId);
        const memory = {
          ...(account.formSkills[key] ?? {}),
          [String(current.form)]: current.damage.skillTypeId,
        };
        restored = memory[String(v)] ?? null;
        account.formSkills = { ...account.formSkills, [key]: memory };
        saveUi(account);
      }
      changeSettingsOf(heroId, {
        ...current,
        form: v,
        damage: { ...current.damage, skillTypeId: restored },
      });
    },
    [settingsOfChamp, changeSettingsOf],
  );

  /** Whether a champion HAS a second form at all — the form button is only
   *  offered for her, and its slot stays reserved for everyone else. */
  const hasAltForm = useCallback(
    (heroId: number) => {
      const champ = session.data?.champions.find((c) => c.id === heroId);
      if (!champ) return false;
      return heroOf(champ.typeId)?.rarity === TOP_RARITY || champ.alt != null;
    },
    [heroOf],
  );

  // ---------------------------- saved configs -------------------------------
  // A config is settings + (optionally) the run they produced, under a name.
  // Everything below writes through the store and keeps the decoded account
  // in step, so the bar reflects the truth without a refetch.

  /** Every config list the UI sees comes through here, in the user's own
   *  order — no surface has to remember to sort. */
  const putPresets = useCallback((next: OptimizerPreset[]) => {
    const ordered = sortPresets(next);
    if (session.data) session.data.presets = ordered;
    setPresets(ordered);
  }, []);

  /** Write one config row back exactly as it stands. The payload is spelled
   *  in `presetPayload`, so rename, hide and move cannot drift apart. */
  const writePreset = useCallback(
    // `what` is a catalog KEY, not a sentence fragment: the failure used to
    // be assembled as "<verb phrase> failed: …", which is an English word
    // order no other language is obliged to keep.
    (p: OptimizerPreset, what: I18nKey) => {
      if (!data) return;
      void api
        .storeSavePreset(data.accountId, p.id, p.name, p.championId, presetPayload(p))
        .catch((e) => setError(t(what, { error: uiMsgFromError(t, e) })));
    },
    [data, t],
  );

  /** The live settings no longer match the config they came from. Structural
   *  compare: the settings are plain JSON, and any edit anywhere counts.
   *  Through `settingsDiffer` — a stored config comes back key-sorted, so a
   *  raw stringify called every loaded config dirty on sight. */
  const dirty = useMemo(() => {
    if (loadedPresetId == null) return false;
    const base = session.loadedPresetSettings;
    return base == null || settingsDiffer(base, settings, freshSettings());
  }, [loadedPresetId, settings, freshSettings]);

  const saveConfig = useCallback(
    ({ id, name, withRun }: { id: string | null; name: string; withRun: boolean }) => {
      if (!data) return;
      const presetId = id ?? `cfg-${Date.now().toString(36)}-${championId ?? 0}`;
      // The run travels with the settings that scored it — a saved config is
      // re-openable later precisely because its builds came along.
      // The record's mode, read off its own builds in the fight that scored
      // them — ONE derivation (`scoreScale`), never a session flag that a
      // reattach or another champion's tick could have left wrong.
      const scale = outcome != null ? scoreScale(outcome.builds) : null;
      const run: SavedRun | null =
        withRun && outcome != null && session.outcomeChampion === championId && championId != null
          ? {
              championId,
              builds: outcome.builds,
              // Written so the record still STATES its own mode; what draws
              // it later is this same function over these same builds.
              survival: scale?.survival ?? false,
              damageRun: scale?.damageRun ?? false,
              complete: outcome.complete,
              stoppedConverged: session.stoppedConverged ?? false,
              currentDamage,
              currentScore,
              // The divisors of the outcome being saved — a config reopened
              // later can re-score its reference row like any other run.
              potentials: session.potentials,
              settings: outcomeSettings ?? settings,
              finishedMs: outcomeMeta?.finishedMs ?? Date.now(),
              elapsedSeconds: outcomeMeta?.elapsedSeconds ?? runSeconds,
              gearChangedMs: outcomeMeta?.gearChangedMs ?? data.gearChangedMs,
              inputDigest: outcomeMeta?.inputDigest ?? null,
              poolPieces: outcomeMeta?.poolPieces ?? null,
            }
          : null;
      const others = presets.filter((p) => p.id !== presetId);
      const preset: OptimizerPreset = {
        id: presetId,
        name,
        championId,
        championName: pickedRow?.name ?? null,
        settings,
        run,
        updatedMs: Date.now(),
        // Overwriting keeps the config where it sits; a new one lands on top,
        // and saving it can never be the gesture that puts it away.
        hidden: false,
        order: presets.find((p) => p.id === presetId)?.order ?? topOrder(others),
      };
      putPresets([preset, ...others]);
      session.loadedPresetId = presetId;
      session.loadedPresetSettings = structuredClone(settings);
      setLoadedPresetId(presetId);
      setConfigNote(
        run == null
          ? t("optimizer.savedConfig", { name: markName(name) })
          : t("optimizer.savedConfigWithBuilds", { name: markName(name), n: run.builds.length }),
      );
      writePreset(preset, "optimizer.saveConfigFailed");
    },
    [
      data,
      championId,
      presets,
      putPresets,
      writePreset,
      settings,
      outcome,
      outcomeSettings,
      outcomeMeta,
      currentDamage,
      currentScore,
      runSeconds,
      pickedRow,
      t,
    ],
  );

  const loadConfig = useCallback(
    (preset: OptimizerPreset, opts: { withRun: boolean }) => {
      // Through `rewriteSettings`, like a panel preset: a config does not
      // re-aim a team its member is linked to. The baseline is what LANDED,
      // so the linked halves do not read as an edit.
      const loaded = rewriteSettings(preset.settings);
      changeSettings(loaded);
      session.loadedPresetId = preset.id;
      session.loadedPresetSettings = structuredClone(loaded);
      setLoadedPresetId(preset.id);
      // A config saved WITH results puts them back on screen — the point of
      // keeping them (equip one later without re-searching). Its builds are
      // the config's champion's; showing them under a different selection
      // would be a lie, so that case loads the settings alone.
      if (opts.withRun && preset.run && preset.run.championId === championId) {
        showSavedRun(preset.run);
        setPickedTab("results");
        setConfigNote(t("optimizer.loadedConfigWithResults", { name: markName(preset.name) }));
      } else {
        setConfigNote(
          preset.run && preset.run.championId !== championId
            ? t("optimizer.loadedConfigForeignResults", {
                name: markName(preset.name),
                champion: markName(preset.championName ?? t("optimizer.anotherChampionMid")),
              })
            : t("optimizer.loadedConfig", { name: markName(preset.name) }),
        );
      }
    },
    [changeSettings, rewriteSettings, championId, showSavedRun, t],
  );

  const renameConfig = useCallback(
    (id: string, name: string) => {
      const target = presets.find((p) => p.id === id);
      if (!target) return;
      const renamed = { ...target, name };
      putPresets(presets.map((p) => (p.id === id ? renamed : p)));
      writePreset(renamed, "optimizer.renameConfigFailed");
    },
    [presets, putPresets, writePreset],
  );

  /** A history row, picked: the run comes back whole — its champion is
   *  selected, its settings become that champion's live settings, and its
   *  builds go on the Results tab — exactly the state the run left behind.
   *  Same doors as loading a config with results (`showSavedRun`, the settings
   *  map), plus the champion switch: the settings are written to the session
   *  BEFORE the switch, so the selection effect reads them as the champion's
   *  own and keeps the outcome we just put up. */
  const openHistoryRow = useCallback(
    async (row: RunHistoryRow) => {
      const account = session.data;
      if (!account) return;
      let entry: RunHistoryEntry | null;
      try {
        // The SEEDED base, like every other decode — a restored run's settings
        // become the live ones and are written back to the store, so decoding
        // them against the bare defaults would re-aim the scenario at the
        // shipped Squishy and persist that (`freshSettingsRef`: this callback
        // is deliberately dependency-free).
        entry = normalizeHistoryEntry(
          await api.storeHistoryGet(account.accountId, row.id),
          freshSettingsRef.current(),
        );
      } catch (e) {
        setError(t("optimizer.readRunFailed", { error: uiMsgFromError(t, e) }));
        return;
      }
      if (!entry) {
        setError(t("optimizer.runUnreadable"));
        return;
      }
      // A TEAM row puts the whole team back: the
      // members return to the bar in the order they ran, each with the
      // settings that run scored, and the first of them takes the screen.
      if (entry.team) {
        const runs = (entry.memberRuns ?? []).filter((r) =>
          account.champions.some((c) => c.id === r.championId),
        );
        if (runs.length === 0) {
          setError(t("optimizer.teamChampionsGone", { team: markName(entry.team.teamName) }));
          return;
        }
        for (const r of runs) {
          setOwnSettings(r.championId, r.settings);
          void api.storeSaveSettings(account.accountId, r.championId, r.settings).catch(() => {});
          account.runs.set(r.championId, r);
        }
        // The stored team if it still exists AND still fields the champions
        // that ran; else the draft — neither a deleted team nor one that has
        // since been re-crewed may cost the user the run it produced.
        const stored = account.teams.teams[entry.team.teamId];
        const ran = new Set(runs.map((r) => r.championId));
        const storedMembers = stored ? materializedTeamPlan(stored).members : [];
        const sameCrew =
          storedMembers.length === ran.size && storedMembers.every((m) => ran.has(m.heroId));
        const restoredTeamId = stored && sameCrew ? entry.team.teamId : null;
        if (!(stored && sameCrew)) {
          const draft = defaultAdHocPlan();
          // Each member carries THE SETTINGS THAT RAN, not a seed taken from
          // her document today: restoring a team run is restoring the setup
          // that produced it, and her own document has moved on since (that
          // is the whole reason the run stores its own copy).
          draft.members = runs.map((r) => ({
            ...newTeamMember(r.championId),
            settings: structuredClone(r.settings),
          }));
          // One champion left of the crew is no team (`endTeamIfSolo`): she
          // runs on her own document, which the loop above just wrote.
          endTeamIfSolo(draft);
          session.customPlan = draft;
          setCustomPlan(draft);
        }
        const first = runs[0];
        setOwnSettings(first.championId, first.settings);
        // The restored run IS the live document now — set explicitly rather
        // than left to the selection effect, which only re-runs when the
        // champion CHANGES and would leave `settingsOwner` null (and the
        // background fetches frozen) when the restore lands on the champion
        // already on screen.
        session.settingsDoc = first.settings;
        setSettings(first.settings);
        session.loadedPresetId = null;
        session.loadedPresetSettings = null;
        setLoadedPresetId(null);
        showSavedRun(first);
        session.championId = first.championId;
        // BOTH halves in one write: the stored team when its crew still
        // matches the run, else nothing (the members came back as a draft
        // above). The member is one of the runs by construction, so the
        // invariant keeps her.
        setSubject({ championId: first.championId, teamId: restoredTeamId });
        setPickedTab("results");
        // Three WHOLE sentences rather than a head plus a spliced tail — the
        // clause explaining WHY it came back as a draft cannot be appended by
        // code and still be translatable.
        setConfigNote(
          stored && sameCrew
            ? t("optimizer.restoredTeam", {
                team: markName(entry.team.teamName),
                when: savedLabel(t, first.finishedMs, Date.now()),
              })
            : stored
              ? t("optimizer.restoredTeamRecrewed", {
                  team: markName(entry.team.teamName),
                  when: savedLabel(t, first.finishedMs, Date.now()),
                })
              : t("optimizer.restoredTeamGone", {
                  team: markName(entry.team.teamName),
                  when: savedLabel(t, first.finishedMs, Date.now()),
                }),
        );
        return;
      }
      const cid = entry.run.championId;
      if (!account.champions.some((c) => c.id === cid)) {
        // One whole sentence each: with a name it reads as a name, and
        // without one the whole sentence changes rather than a word in it.
        setError(
          row.meta.championName == null
            ? t("optimizer.championGoneUnnamed")
            : t("optimizer.championGone", { champion: markName(row.meta.championName) }),
        );
        return;
      }
      setOwnSettings(cid, entry.run.settings);
      void api.storeSaveSettings(account.accountId, cid, entry.run.settings).catch(() => {});
      // See the team branch above: the restored run is the live document.
      session.settingsDoc = entry.run.settings;
      setSettings(entry.run.settings);
      // A run from the history is not a saved config: whatever config was
      // loaded no longer describes the live settings.
      session.loadedPresetId = null;
      session.loadedPresetSettings = null;
      setLoadedPresetId(null);
      showSavedRun(entry.run);
      session.championId = cid;
      // A SINGLE champion's run is a single-champion subject, so the team
      // goes down with the restore. It used to set
      // the champion alone and leave whatever team was up beside her — and
      // because a shown team makes the live document that team's copy of a
      // member, the restored run's settings were then read against a team
      // that had never heard of her.
      setSubject({ championId: cid, teamId: null });
      setPickedTab("results");
      setConfigNote(
        t("optimizer.restoredRun", { when: savedLabel(t, entry.run.finishedMs, Date.now()) }),
      );
    },
    [showSavedRun, t, setSubject],
  );

  /** Put a config away (or bring it back). It keeps everything — its place,
   *  its results — and only leaves the pick list. */
  const hideConfig = useCallback(
    (id: string, hidden: boolean) => {
      const target = presets.find((p) => p.id === id);
      if (!target) return;
      const next = { ...target, hidden };
      putPresets(presets.map((p) => (p.id === id ? next : p)));
      setConfigNote(
        hidden
          ? t("optimizer.hidConfig", { name: markName(target.name) })
          : t("optimizer.unhidConfig", { name: markName(target.name) }),
      );
      writePreset(next, hidden ? "optimizer.hideConfigFailed" : "optimizer.restoreConfigFailed");
    },
    [presets, putPresets, writePreset, t],
  );

  /** Move a config one place. `reorderPresets` hands back the rows whose
   *  number actually changed, so a move writes those and nothing else. */
  const moveConfig = useCallback(
    (id: string, by: -1 | 1) => {
      const { list, changed } = reorderPresets(presets, id, by);
      if (changed.length === 0) return;
      putPresets(list);
      for (const p of changed) writePreset(p, "optimizer.reorderConfigsFailed");
    },
    [presets, putPresets, writePreset],
  );

  // ---- panel presets (proposal §2) ----------------------------------------
  // Same four gestures as the config above, one scope down. A panel preset is
  // account-wide (championId null) because a slot template or a set of glyph
  // floors is worth exactly as much on the next champion.
  const putPanelPresets = useCallback((next: PanelPreset[]) => {
    const ordered = sortPresets(next);
    if (session.data) session.data.panelPresets = ordered;
    setPanelPresets(ordered);
  }, []);

  /** A panel preset's twin of `writePreset` — one row, one payload spelling. */
  const writePanelPreset = useCallback(
    /** `what` is a catalog KEY — see `writePreset`. */
    (p: PanelPreset, what: I18nKey) => {
      if (!data) return;
      void api
        .storeSavePreset(data.accountId, p.id, p.name, null, panelPresetPayload(p))
        .catch((e) => setError(t(what, { error: uiMsgFromError(t, e) })));
    },
    [data, t],
  );

  /** Per panel: does it differ from the preset it loaded? Same structural
   *  compare as the config's dirty dot, over that panel's slice alone. */
  const panelDirty = useCallback(
    (scope: PanelScope) => {
      const base = loadedPanel[scope];
      if (base == null) return false;
      return slicesDiffer(base.slice, sliceOf(scope, shownSettings));
    },
    [loadedPanel, shownSettings],
  );

  const savePanelPreset = useCallback(
    (scope: PanelScope, { id, name }: { id: string | null; name: string }) => {
      if (!data) return;
      const presetId = id ?? `pan-${scope}-${Date.now().toString(36)}`;
      const slice = sliceOf(scope, shownSettings);
      const others = panelPresets.filter((p) => p.id !== presetId);
      const preset: PanelPreset = {
        id: presetId,
        name,
        scope,
        slice,
        updatedMs: Date.now(),
        hidden: false,
        // Its place is per LIST, and each scope has its own list — so a new
        // preset only has to clear the ones it will actually stand beside.
        order:
          panelPresets.find((p) => p.id === presetId)?.order ??
          topOrder(others.filter((p) => p.scope === scope)),
      };
      putPanelPresets([preset, ...others]);
      session.loadedPanel = {
        ...session.loadedPanel,
        [scope]: { id: presetId, slice: structuredClone(slice) },
      };
      setLoadedPanel(session.loadedPanel);
      setConfigNote(t("optimizer.savedPreset", { name: markName(name) }));
      writePanelPreset(preset, "optimizer.savePresetFailed");
    },
    [data, panelPresets, putPanelPresets, writePanelPreset, shownSettings, t],
  );

  const loadPanelPreset = useCallback(
    (preset: PanelPreset) => {
      changeSettings(rewriteSettings(applySlice(settings, preset.slice)));
      session.loadedPanel = {
        ...session.loadedPanel,
        [preset.scope]: { id: preset.id, slice: structuredClone(preset.slice) },
      };
      setLoadedPanel(session.loadedPanel);
      setConfigNote(t("optimizer.loadedPreset", { name: markName(preset.name) }));
    },
    [changeSettings, settings, t, rewriteSettings],
  );

  const renamePanelPreset = useCallback(
    (id: string, name: string) => {
      const target = panelPresets.find((p) => p.id === id);
      if (!target) return;
      const renamed = { ...target, name };
      putPanelPresets(panelPresets.map((p) => (p.id === id ? renamed : p)));
      writePanelPreset(renamed, "optimizer.renamePresetFailed");
    },
    [panelPresets, putPanelPresets, writePanelPreset],
  );

  const hidePanelPreset = useCallback(
    (id: string, hidden: boolean) => {
      const target = panelPresets.find((p) => p.id === id);
      if (!target) return;
      const next = { ...target, hidden };
      putPanelPresets(panelPresets.map((p) => (p.id === id ? next : p)));
      setConfigNote(
        hidden
          ? t("optimizer.hidConfig", { name: markName(target.name) })
          : t("optimizer.unhidConfig", { name: markName(target.name) }),
      );
      writePanelPreset(
        next,
        hidden ? "optimizer.hidePresetFailed" : "optimizer.restorePresetFailed",
      );
    },
    [panelPresets, putPanelPresets, writePanelPreset, t],
  );

  /** Reordering happens within ONE scope: the panels are separate lists that
   *  merely share a store table, and a Glyphs preset has no place among the
   *  Slots ones. */
  const movePanelPreset = useCallback(
    (id: string, by: -1 | 1) => {
      const scope = panelPresets.find((p) => p.id === id)?.scope;
      if (scope == null) return;
      const { list, changed } = reorderPresets(
        panelPresets.filter((p) => p.scope === scope),
        id,
        by,
      );
      if (changed.length === 0) return;
      putPanelPresets([...panelPresets.filter((p) => p.scope !== scope), ...list]);
      for (const p of changed) writePanelPreset(p, "optimizer.reorderPresetsFailed");
    },
    [panelPresets, putPanelPresets, writePanelPreset],
  );

  const deletePanelPresets = useCallback(
    (ids: string[]) => {
      if (!data || ids.length === 0) return;
      const gone = new Set(ids);
      putPanelPresets(panelPresets.filter((p) => !gone.has(p.id)));
      // A deleted preset can't stay "loaded" anywhere.
      const nextLoaded: PanelLoadState = { ...session.loadedPanel };
      for (const scope of PANEL_SCOPES)
        if (nextLoaded[scope] && gone.has(nextLoaded[scope].id)) delete nextLoaded[scope];
      session.loadedPanel = nextLoaded;
      setLoadedPanel(nextLoaded);
      setConfigNote(t("optimizer.deletedPresets", { n: ids.length }));
      for (const id of ids)
        void api
          .storeDeletePreset(data.accountId, id)
          .catch((e) =>
            setError(t("optimizer.deletePresetFailed", { error: uiMsgFromError(t, e) })),
          );
    },
    [data, panelPresets, putPanelPresets, t],
  );

  /** Clear a tab to defaults — every card on it, from the SAME card slices
   *  its preset and a Copy use, so the three gestures cannot drift apart. A
   *  linked card is the team's and stays (`rewriteSettings`). */
  const resetPanel = useCallback(
    (scope: PanelScope) => {
      changeSettings(rewriteSettings(applySlice(settings, tabSliceOf(scope, freshSettings()))));
      session.loadedPanel = { ...session.loadedPanel, [scope]: undefined };
      setLoadedPanel(session.loadedPanel);
    },
    [changeSettings, settings, freshSettings, rewriteSettings],
  );

  /** A tab whose cards were just copied over no longer matches whatever
   *  preset it had loaded. Saying so keeps the loaded name honest, exactly
   *  as an edited slider would. */
  const forgetLoadedFor = useCallback((cards: readonly CardScope[]) => {
    const next = { ...session.loadedPanel };
    for (const scope of PANEL_SCOPES)
      if (TAB_CARDS[scope].some((c) => cards.includes(c))) next[scope] = undefined;
    session.loadedPanel = next;
    setLoadedPanel(next);
  }, []);

  /** Take the ticked cards FROM another champion: her slices, laid over
   *  ours. The same card slices Reset clears and a preset carries, so the
   *  three gestures move exactly the same thing. */
  const copyPanelFrom = useCallback(
    (cards: readonly CardScope[], sourceId: number) => {
      changeSettings(
        rewriteSettings(applySlice(settings, slicesOf(cards, settingsOfChamp(sourceId)))),
      );
      forgetLoadedFor(cards);
    },
    [changeSettings, settings, settingsOfChamp, rewriteSettings, forgetLoadedFor],
  );

  /** Give the ticked cards TO other champions. Writes each target through
   *  `changeSettingsOf`, so a copy to ten champions is ten store writes and
   *  no debounce can lose nine of them. */
  const copyPanelTo = useCallback(
    (cards: readonly CardScope[], targetIds: number[]) => {
      const slice = slicesOf(cards, shownSettings);
      for (const id of targetIds) {
        if (id === championId) continue;
        changeSettingsOf(id, applySlice(settingsOfChamp(id), slice));
      }
    },
    [shownSettings, championId, changeSettingsOf, settingsOfChamp],
  );

  /** The cards the team owns for this champion — offered dead in the copy
   *  dialog, and never pre-ticked. */
  const linkedCards = useMemo(
    () =>
      new Set<CardScope>(SHARED_CARDS.filter((c) => teamLinks[c]).map((c) => SHARED_CARD_SCOPE[c])),
    [teamLinks],
  );

  /** Open the copy dialog with `cards` ticked — a tab bar passes its own,
   *  the header every card. */
  const openCopy = useCallback(
    (cards: readonly CardScope[], dir: "from" | "to") =>
      setCopyPanel({ cards: cards.filter((c) => !linkedCards.has(c)), dir }),
    [linkedCards],
  );

  /** The cards THE Copy opens with: the tab on screen's, or every card from
   *  a tab that is not a settings panel. */
  const copyCards: readonly CardScope[] = (PANEL_SCOPES as readonly string[]).includes(tab)
    ? TAB_CARDS[tab as PanelScope]
    : CARD_SCOPES;

  /** Which champions a copy could reach: everyone on the roster but the one
   *  on screen. */
  const copyTargetCount = useMemo(
    () => Math.max(0, (data?.champions.length ?? 0) - (championId != null ? 1 : 0)),
    [data, championId],
  );

  /** Who the copy dialog TICKS when it opens — the rows it shows, which is
   *  the team when there is one and the whole roster otherwise, matching the
   *  `scope` below. Widening the scope to the roster does not tick the rows
   *  it reveals: that is the point of widening it by hand. */
  const copyTargetIds = useMemo(
    () =>
      shownPlan.members.length > 0
        ? shownPlan.members.map((m) => m.heroId)
        : (data?.champions ?? []).map((c) => c.id),
    [shownPlan, data],
  );

  /** One panel's `[preset ▾] [Reset]`. */
  const panelBarFor = useCallback(
    (scope: PanelScope, compact?: boolean) => (
      <PanelBar
        compact={compact}
        scope={scope}
        presets={panelPresets.filter((p) => p.scope === scope)}
        loadedId={loadedPanel[scope]?.id ?? null}
        dirty={panelDirty(scope)}
        onSave={(opts) => savePanelPreset(scope, opts)}
        onLoad={loadPanelPreset}
        onRename={renamePanelPreset}
        onDelete={deletePanelPresets}
        onHide={hidePanelPreset}
        onMove={movePanelPreset}
        onReset={() => resetPanel(scope)}
      />
    ),
    [
      panelPresets,
      loadedPanel,
      panelDirty,
      savePanelPreset,
      loadPanelPreset,
      renamePanelPreset,
      deletePanelPresets,
      hidePanelPreset,
      movePanelPreset,
      resetPanel,
    ],
  );

  /** Replace the team on screen with the champions who fought a battle —
   *  the team picker's "From a past battle…".
   *
   *  It REPLACES a member list, so it asks first whenever there is something
   *  to lose. Like every other membership edit it forks a NAMED team rather
   *  than editing it and lands on the draft — so what a seed can actually
   *  destroy is the UNNAMED draft, and only that.
   *
   *  It used to ask on the plan ON SCREEN, which over a stored team meant
   *  asking to replace champions that the fork leaves exactly where they are
   *  ("that would make sense if I could get back to
   *  that ad-hoc team"). A question about a loss that does not happen teaches
   *  people to dismiss the one that does, so it is asked where the loss is:
   *  against `customPlan`, the draft the seed overwrites. */
  const seedFromFight = useCallback(
    async ({ members: seeded, label, stageId, key }: FightSeedPick) => {
      const had = customPlan.members.length;
      if (
        had > 0 &&
        !(await confirm({
          title: t("optimizer.replaceTeamChampionsTitle"),
          detail: t("optimizer.replaceTeamChampionsDetail", { had, n: seeded.length, label }),
          action: t("optimizer.replace"),
        }))
      )
        return;
      // The replace question above already covers losing the draft, so the
      // membership write must not ask a second one. It answers with the
      // subject it LANDED on — which is not necessarily the one on screen a
      // moment ago — and the enemy write below aims at that.
      const subject = await setMembers(
        seeded.map((m) => m.heroId),
        {
          alreadyAsked: true,
          // As the game fielded them — a draft that already held some of them
          // must not keep its own rank for those.
          ranked: true,
        },
      );
      if (subject == null) return;
      // BOTH halves in one write, against the subject `setMembers` LANDED on
      // rather than the one this closure captured: a named team forks to the
      // draft, so the team the page is about may have changed a line ago.
      // Through `setSubject` like every other navigation, so the champion and
      // the team cannot be left disagreeing here either.
      if (seeded.length > 0) setSubject({ championId: seeded[0].heroId, teamId: subject.teamId });
      // AND aim the fight at where it ran. The members
      // alone answer "who fought"; the point of seeding is "optimize for THAT
      // battle", and the Enemy card is the other half of that sentence.
      //
      // Written to the TEAM's shared enemy and place directly, never through
      // `changeSettings` (the Team setup tab's Enemy
      // card did not move). That route reads three things this callback
      // captured BEFORE the seed above ran — `shownSettings`, `planMember`
      // and `teamLinks` — so it cloned the previous champion's whole
      // document onto the new member, and routed the enemy to the team only
      // if the champion who happened to be on screen a moment ago was a
      // linked member. Seeding from a NAMED team made it worse still:
      // `setMembers` forks to the scratch, so the stale writer aimed the team
      // that was just left. The shared enemy is a plan slice; this writes
      // that slice, which is what the Team setup card renders.
      //
      // Through `applyStagePick` — the one door a StagePick turns into
      // scenario state — so this surface cannot land on different settings
      // than the picker does for the same stage. It takes a whole settings
      // document, so it gets the one the Team setup tab's own cards edit
      // (`teamScenarioSettings` over the freshly seeded plan), never the
      // champion's.
      //
      // Silent, in the same action as the member seed: the replace question
      // above already bought consent for re-aiming this team.
      const place = placeOfStageId(stageId);
      const pick = place && (await resolveWholeStage(place, heroOf).catch(() => null));
      // Seeded from an UNAIMED enemy, never from the plan the subject already
      // carries (the card named the seeded stage but
      // stated the previous team's numbers). `applyStagePick` writes only the
      // axes a pick actually states, so anything underneath SURVIVES — a fork
      // inherits the old team's enemy, and the leftovers read as a fight
      // nobody configured: a "Tanky" preset's HP/DEF/ATK and its 50% Ignore
      // DEF sitting under a freshly named stage, `kind: "pvp"` beside a
      // dungeon place. Re-aiming means stating the new fight and nothing of
      // the old one.
      //
      // The CIRCUMSTANCES are the deliberate exception (`ENEMY_CIRCUMSTANCES`
      // — HP at cast, DEF destroyed, Cruelty shred): they describe how the
      // fight is going rather than who is in it, no pick states them, and
      // they are the user's own answer.
      //
      // The floor is the app's CONFIGURED DEFAULTS, not `UNAIMED_ENEMY`'s
      // zeros ("the stats are all wrong, mostly 0").
      // A stage whose tuning nothing states — Champion Proving Grounds is the
      // known case, its `modifiers` empty and no capture behind it — folds
      // every axis to null ON PURPOSE (`stageEnemySheet`'s `tuningUnknown`:
      // the champion's own sheet differs there by ~6x, so stating it would be
      // a lie). `writeSheet` then writes nothing, which is right — but it
      // leaves whatever the floor held, and a floor of zeros is a fight with
      // no enemy in it. The defaults are the same numbers a fresh Enemy card
      // opens on anywhere else, so an unstatable axis reads as "the usual
      // enemy" rather than as zero.
      const next = teamScenarioSettings(config, subject.plan, place);
      const held = next.damage.enemy;
      next.damage.enemy = {
        ...enemyDefaults(config),
        // The defaults' own `source` is the named-enemy chip they are aimed
        // at, and this card is about to be aimed at a STAGE — two rival
        // answers, and the chip row reads whichever is left. Cleared here so
        // the pick below is the only thing that names this fight; a pick that
        // fails closed leaves it unaimed, which is honest.
        source: null,
        // `dungeon` is NOT carried, though it sits in the same group: it
        // follows the PLACE (`setPlace` sets it from the region every time),
        // so it is stated by the aim rather than answered by the user.
        defDestroyed: held.defDestroyed,
        cruelty: held.cruelty,
        hpFrac: held.hpFrac,
        place: held.place,
      };
      // `applyStagePick` FAILS CLOSED on a pick whose region this build's
      // corpus places in no area — it writes nothing and says so. The seed
      // had ALREADY reset the card to the defaults above, so a silent miss
      // would store a fight whose `place` named a dungeon while `dungeon`
      // and `context.area` said otherwise: the exact three-way disagreement
      // the fail-closed exists to prevent. Answered by falling through to the
      // archive branch, which aims what it can from the capture and leaves
      // the rest unaimed.
      const aimed = pick != null && applyStagePick(next, pick);
      if (!aimed) {
        // No stage to read — an ARENA fight (or any `stageShape: "none"`
        // mode), which fields no line-up a corpus could know; or a pick that
        // failed closed, where the honest place is NONE. Either way `setPlace`
        // is what keeps `place`, `dungeon` and `context.area` one answer.
        setPlace(next, pick ? null : place);
        // The capture is the only witness to who stood there, so the enemy
        // comes from what was actually fought: the hardest value per axis
        // across every opponent and every turn.
        //
        // The LIVE squad carries no capture (`key: null`) — it is a team
        // standing in the game's picker, not a battle that happened, so there
        // is no opponent to read. It seeds its champions and leaves the aim
        // alone, which is all the row ever promised.
        //
        // A capture with nothing to read STILL AIMS THE PLACE. This used to
        // `return`, abandoning the write entirely — so a fight whose stage
        // the corpus cannot line up (an unreadable capture, or a stage newer
        // than this build) seeded its members and left the card saying "Pick
        // a stage…", the same do-nothing the whole seed was reported for.
        // Best-effort means the half we HAVE lands, never that both are
        // dropped because one is missing.
        if (key != null) {
          // BOTH awaits inside the catch: opening the capture is the step that
          // rejects (a fight pruned from the archive since the menu listed it),
          // and a `.catch` on the fold alone never saw it — the throw escaped
          // the seed and `writeSharedScenario` below never ran, dropping the
          // members too. Best-effort, exactly as the note above says.
          const fold = await api
            .fightArchiveOpen(key)
            .then(foldArchivedEnemy)
            .catch(() => null);
          if (fold != null) applyArchivedEnemy(next, fold, key);
        }
      }
      // The whole shared scenario goes to its stores — the enemy and the
      // context onto the plan, the place onto `Team.battle.place` — the same
      // split `TeamMode`'s own `adoptScenario` makes, read off the same
      // document. Addressed by the subject `setMembers` reported, so a seed
      // that forked a named team aims the FORK rather than the team it left.
      writeSharedScenario(subject.teamId, next);
      // …and make the Team setup tab pick it up: it holds the shared cards in
      // state seeded at mount, so the plan moving under it is invisible
      // without this.
      setAimEpoch((n) => n + 1);
    },
    [customPlan, confirm, setMembers, setSubject, t, heroOf, config, writeSharedScenario],
  );

  /** The team link, for the two Scenario cards a team shares.
   *  It used to be an icon on the member's row in the Members
   *  card; it now rides on the cards it actually governs, where the champion
   *  whose scenario it is about is the one on screen.
   *
   *  Only meaningful for a member of the plan on screen: a champion in no
   *  team has no shared scenario to take, so the control is absent rather
   *  than disabled — there is nothing to explain. */
  const scenarioMember = planMember;

  /**
   * Turn one of the two shared-scenario links on or off.
   *
   * UNLINKING SEEDS HER UNSHARED COPY from the team first. While linked, the
   * copy underneath sits untouched — possibly stale by weeks — so flipping
   * the link off without seeding would swap the fight out from under her: she
   * was running the team's boss, and one click later she is aimed at whatever
   * that copy last held, with nothing on screen having said so. Unlinking
   * means "keep what I am running, unshared", which is the only reading under
   * which the toggle is safe to click.
   *
   * "Unshared" means unshared WITHIN THE TEAM — the seed goes to the team's
   * copy of her (`changeSettingsOf` routes it there), never to her own
   * document. Unlinking a member in one team must not re-aim her in another.
   *
   * LINKING needs no seed: the team's values are about to cover hers anyway,
   * and her private copy is what she gets back if she unlinks again.
   */
  const setScenarioLink = useCallback(
    (which: SharedCard, on: boolean) => {
      if (championId == null) return;
      if (!on) {
        // Fork: the merged view she was running becomes her own, for THIS
        // card only — the other links keep doing whatever they were doing.
        changeSettingsOf(championId, mergeTeamSettings(settings, sharedPlan, linksOnly(which)));
      }
      patchShownPlan((p) => {
        const target = p.members.find((m) => m.heroId === championId);
        if (target) setMemberLink(target, which, on);
      });
    },
    [championId, settings, sharedPlan, patchShownPlan, changeSettingsOf],
  );

  /** ONE link control, built for either card.
   *
   *  The two are asked separately because they are two questions — "same
   *  place and leader?" and "same target?" — and a team often shares one
   *  without the other. Each rides in the header of the card it governs, and
   *  each shows the state it is IN: linked when the team's values are what
   *  this champion will run with.
   *
   *  Absent for a champion in no team: there is no shared scenario to take,
   *  so the control has nothing to say and is not drawn disabled. */
  const scenarioLinkFor = (which: SharedCard, what: string): ReactNode | undefined => {
    if (!scenarioMember) return undefined;
    const linked = memberLinks(scenarioMember)[which];
    return (
      <TeamLinkButton linked={linked} what={what} onClick={() => setScenarioLink(which, !linked)} />
    );
  };

  const deleteConfigs = useCallback(
    (ids: string[]) => {
      if (!data || ids.length === 0) return;
      const gone = new Set(ids);
      putPresets(presets.filter((p) => !gone.has(p.id)));
      if (loadedPresetId != null && gone.has(loadedPresetId)) {
        session.loadedPresetId = null;
        session.loadedPresetSettings = null;
        setLoadedPresetId(null);
      }
      setConfigNote(t("optimizer.deletedConfigs", { n: ids.length }));
      for (const id of ids)
        void api
          .storeDeletePreset(data.accountId, id)
          .catch((e) =>
            setError(t("optimizer.deleteConfigFailed", { error: uiMsgFromError(t, e) })),
          );
    },
    [data, presets, putPresets, loadedPresetId, t],
  );

  const exportConfigs = useCallback(
    (ids: string[]) => {
      const chosen = presets.filter((p) => ids.includes(p.id));
      if (chosen.length === 0) return;
      const doc = presetExport(chosen, Date.now());
      const name =
        chosen.length === 1
          ? `${exportFileSlug(chosen[0].name)}.ruestmeister-optimizer.json`
          : `optimizer-configs-${chosen.length}.ruestmeister-optimizer.json`;
      void api
        .saveTextExport(name, JSON.stringify(doc, null, 2))
        .then((path) => setConfigNote(t("optimizer.exportedTo", { path })))
        .catch((e) => setError(t("optimizer.exportFailed", { error: uiMsgFromError(t, e) })));
    },
    [presets, t],
  );

  const importConfigs = useCallback(
    async (file: File) => {
      if (!data) return;
      try {
        const parsed = parsePresetExport(JSON.parse(await file.text()), t);
        if (parsed.length === 0) {
          setError(t("optimizer.importNoConfigs"));
          return;
        }
        const tag = Date.now();
        const top = topOrder(presets);
        const added: OptimizerPreset[] = parsed.map((c, i) => ({
          id: `cfg-${tag.toString(36)}-i${i}`,
          name: c.name,
          championId: c.championId,
          championName: c.championName,
          settings: c.settings,
          run: c.run,
          updatedMs: tag,
          // An import arrives on top, in the file's own order, and never
          // hidden — an import you cannot see reads as an import that failed.
          hidden: false,
          order: top - (parsed.length - 1 - i),
        }));
        putPresets([...added, ...presets]);
        setConfigNote(t("optimizer.importedConfigs", { n: added.length }));
        for (const p of added) writePreset(p, "optimizer.importConfigFailed");
      } catch (e) {
        setError(t("optimizer.importFailed", { error: uiMsgFromError(t, e) }));
      }
    },
    [data, presets, putPresets, writePreset, t],
  );

  /** A finished run becomes THE outcome (invoke reply and done-event both
   *  land here — idempotent) AND is persisted as the champion's last run, so
   *  it is still there after an app restart. Hands the persisted record back
   *  so the caller can decide whether it also joins the run history (the run
   *  loop and the done-event do; a reattach that merely re-adopts a result
   *  already shown once does not). */
  const adoptResult = useCallback(
    (r: OptimizerRunResult): SavedRun => {
      session.outcome = r.outcome;
      session.outcomeChampion = r.championId;
      session.currentDamage = r.currentDamage;
      session.currentScore = r.currentScore;
      session.currentSetAxes = r.currentSetAxes ?? null;
      session.potentials = r.potentials;
      setOutcome(r.outcome);
      setCurrentDamage(r.currentDamage);
      setCurrentScore(r.currentScore);
      setRunSeconds(r.elapsedMs / 1000);
      const account = session.data;
      // The settings the run was SCORED with, rebuilt the way the queue
      // resolved them (`ranWithSettings` — a member's team copy with the
      // shared cards laid over it). The MODE does not come from them —
      // `scoreScale` reads it off the builds' own scale — which is what once
      // persisted raw-damage runs that rendered as "1142727276.4%".
      //
      // NOT `session.outcomeSettings`: nothing writes it at run start and its
      // one writer (`showSavedRun`) tags it with whichever run was last put
      // on SCREEN, so it is only ever a leftover. Reading it stored a
      // previously shown run's settings as this run's provenance, and the
      // Results band then said "the settings changed since this run" on a run
      // that had just landed.
      const ranWith = ranWithSettingsRef.current(r.championId);
      const mode = scoreScale(r.outcome.builds);
      const run: SavedRun = {
        championId: r.championId,
        builds: r.outcome.builds,
        survival: mode.survival,
        damageRun: mode.damageRun,
        complete: r.outcome.complete,
        covered: r.outcome.covered,
        stoppedConverged: session.stoppedConverged ?? false,
        currentDamage: r.currentDamage,
        currentScore: r.currentScore,
        currentSetAxes: r.currentSetAxes,
        potentials: r.potentials,
        settings: ranWith,
        finishedMs: Date.now(),
        elapsedSeconds: r.elapsedMs / 1000,
        gearChangedMs: account?.gearChangedMs ?? null,
        inputDigest: r.inputDigest ?? null,
        poolPieces: r.pool.owned,
      };
      // A team member's search the queue started before a webview reload:
      // the bounds it was held to were saved with the queue (F16), so the
      // run keeps them and its digest is asked with them.
      const teamBounds = takeLiveBounds(r.championId);
      if (teamBounds.length > 0) run.teamBounds = teamBounds;
      // The run's own settings are what its digest and its "settings
      // changed" reading are asked with — never whatever run was on screen
      // before (`showSavedRun` does the same for a stored run).
      session.outcomeSettings = ranWith;
      setOutcomeSettings(ranWith);
      session.outcomeMeta = {
        finishedMs: run.finishedMs,
        elapsedSeconds: run.elapsedSeconds,
        gearChangedMs: run.gearChangedMs,
        inputDigest: run.inputDigest,
        poolPieces: run.poolPieces,
        teamBounds: run.teamBounds,
      };
      setOutcomeMeta(session.outcomeMeta);
      if (account) {
        account.runs.set(r.championId, run);
        void api.storeSaveRun(account.accountId, r.championId, run).catch(() => {});
      }
      return run;
    },
    // Dependency-free on purpose: everything it reads is either `session`
    // (which outlives the page) or the settings ref above.
    [],
  );

  /** Auto-tagging (Settings → Tags): a run the user
   *  LET FINISH presses the account's auto-tag onto its top build's pieces
   *  — so the gear the optimizer would put on someone is marked in the Gear
   *  screen without a hand touching it. "Let finish" is the run's own end,
   *  or the green Finish once it had converged (pressed by the user or by
   *  auto-finish); a Cancel before that tags nothing — the answer it
   *  stopped on is not the one it was asked for. Additive: earlier marks
   *  stay, so the tag reads "the optimizer picked this for someone". */
  const autoTagRun = useCallback(
    (r: OptimizerRunResult) => {
      const account = session.data;
      if (!account) return;
      // `withAutoTag` is the ONE reading of Settings → Tags, shared with
      // the queue's `afterRun`. Spelling it here as "the winner's pieces" is
      // what let this path miss the DEPTH the slider promises: a run adopted
      // after a webview reload marked only `builds[0]` while the same run
      // finishing normally marked the top N.
      const next = withAutoTag(account.tags, r.outcome.builds);
      if (next) saveTags(next);
    },
    [saveTags],
  );

  // The search lives on a native thread — when the webview reloads mid-run,
  // the invoke reply has no receiver anymore. The done-event is the reattach
  // path for the result; the top-event streams best-so-far while it runs.
  useEffect(() => {
    const unDone = listen<OptimizerRunResult>(OPTIMIZER_DONE_EVENT, (e) => {
      // ONE event per solver call. The QUEUE's runs fire it too, once per
      // search of a stack — the queue owns those results (it merges, records,
      // reserves, tags), and adopting them here would overwrite the page's
      // outcome with each member's and press the auto-tag a second time.
      if (queueBusy()) return;
      if (session.data && session.data.accountId === e.payload.accountId) {
        // No loop owns an ORPHAN search, so this event is the stack's
        // bookkeeper: fold this setup's builds into whatever was merged
        // before the reload, exactly as the loop would have. Adopting the
        // payload alone made a 3-setup run show only the last setup.
        const at = session.stackNext;
        const builds: SolverBuild[] = e.payload.outcome.builds.map((b) => ({
          ...b,
          setup: at?.setup ?? 0,
          grant: at?.grant ?? 0,
        }));
        const merged = mergeRunResults(session.stackMerged, e.payload, builds);
        session.stackMerged = merged;
        // A run that finished after a webview reload is still a run the user
        // let run — it joins the history like any other, and only one that
        // ran to its end earns the auto-tag.
        recordHistory(adoptResult(merged));
        if (merged.outcome.complete) autoTagRun(merged);
      }
      // Whosever run it was, it is over — the watcher must not keep a live
      // rail (and a Cancel that stops nothing) on a search that ended.
      session.liveTop = null;
      orphanSearchEnded();
    });
    const unTop = listen<OptimizerTop>(OPTIMIZER_TOP_EVENT, (e) => {
      if (!session.data || session.data.accountId !== e.payload.accountId) return;
      // The event carries only the search CURRENTLY running, so on a stack it
      // must be shown ON TOP of the searches already finished — not instead
      // of them ("only the last of the 3 is
      // visible"). A queue-driven subject keeps that pair on `queueSession`;
      // an orphan's lives in the page session.
      const inQueue = queueBusy();
      const done = inQueue ? queueSession.stackBuilds : (session.stackMerged?.outcome.builds ?? []);
      const at = inQueue ? queueSession.stackNext : session.stackNext;
      const live: SolverBuild[] = e.payload.builds.map((b) => ({
        ...b,
        setup: at?.setup ?? 0,
        grant: at?.grant ?? 0,
      }));
      const interim: SolverOutcome = {
        // Ranked the way the finished table will be — a raw-score sort here
        // contradicted the run's own tie-tolerance order the moment it
        // finished.
        builds: rankBuilds([...done, ...live], e.payload.tieTolerance ?? 0),
        evaluated:
          (inQueue ? 0 : (session.stackMerged?.outcome.evaluated ?? 0)) + e.payload.evaluated,
        checked: (inQueue ? 0 : (session.stackMerged?.outcome.checked ?? 0)) + e.payload.checked,
        complete: false,
        // A live run's settled share is the PROGRESS rail's business (it is
        // per-phase and still moving); the Results note only speaks once the
        // run has stopped, so an interim outcome carries no claim.
        covered: Number.NaN,
        reduction: [],
      };
      // Kept whoever is on screen: a switch back to this champion shows it
      // at once (`showLiveTop`).
      session.liveTop = {
        championId: e.payload.championId,
        outcome: interim,
        // The live builds are THIS run's: the table reads them with its
        // settings, never the last finished run's (whose Damage column could
        // vanish mid-run, the table re-laying out without it).
        settings: ranWithSettingsRef.current(e.payload.championId),
        currentDamage: e.payload.currentDamage,
        currentScore: e.payload.currentScore,
        currentSetAxes: e.payload.currentSetAxes ?? null,
        // Absent in mock fixtures (and in any build older than the field), and
        // then the row simply keeps the score it has rather than losing the
        // ability to re-derive one it never had.
        potentials: e.payload.potentials ?? null,
      };
      // Best-so-far for a champion the user is NOT looking at changes nothing
      // on this page (a team run on member 4 wiped
      // the finished results of member 1 the moment it ticked). The page owns
      // ONE outcome slot; claiming it here disowned the run actually on
      // screen, which then rendered as an empty result list until the
      // champion was deselected and picked again. The queue keeps this
      // search's progress itself, and the run rail is what shows it.
      if (session.championId !== e.payload.championId) return;
      showLiveTop(session.liveTop);
    });
    return () => {
      void unDone.then((f) => f());
      void unTop.then((f) => f());
    };
  }, [adoptResult, recordHistory, autoTagRun, showLiveTop]);

  // Reattach on mount/account load: a run started before a UI reload is
  // still crunching (the watcher adopts it as an ORPHAN — the rail shows it
  // and Cancel works), or finished while the UI was away (adopt its result).
  useEffect(() => {
    if (!data) return;
    // A QUEUE-driven search never needs this path — its loop survives page
    // switches, and the watcher is already tracking it.
    if (queueBusy()) return;
    let stale = false;
    api
      .optimizerStatus()
      .then((s) => {
        if (stale) return;
        if (s.running) {
          if (s.accountId !== data.accountId) return;
          // Idempotent: a watcher already tracking keeps its clocks — the
          // search outlives the UI, so its start time is the BACKEND's fact,
          // and re-tagging the convergence inputs on every visit is exactly
          // the never-converges bug.
          adoptOrphanSearch({
            championId: s.championId,
            startedMs: s.startedMs,
            paused: s.paused,
            progress: {
              evaluated: s.evaluated,
              checked: s.checked,
              best: s.best,
              covered: s.covered,
              phase: s.phase ?? "prepare",
            },
          });
        } else {
          // The backend says nothing is running, so no live-run state may
          // survive here — a run that ENDED while the page was away must not
          // come back as a live rail with a Cancel that stops nothing.
          orphanSearchEnded();
          if (s.result && s.result.accountId === data.accountId && session.outcome == null) {
            adoptResult(s.result);
          }
        }
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [data, adoptResult]);

  // Follow the APP-level viewed account (status-header switcher; it follows
  // the live game account automatically).
  //
  // ONCE PER VIEWED ACCOUNT. A store whose answer names another account
  // (none kept for the viewed one) left `data` mismatched for good, and with
  // `data` a dependency every answer asked again: an endless reload that
  // re-rendered the whole page some 30 times a second, and every click
  // waited behind it.
  const followedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!viewAccount || data?.accountId === viewAccount) return;
    if (followedRef.current === viewAccount) return;
    // The SAME config wait as the first load below, and for the same reason:
    // `loadStore` decodes every stored run and settings row against
    // `freshSettingsRef`, which is seeded from the config. This effect is not
    // a rare path — on a page with an account already viewed it fires on
    // mount, ahead of the config, and then the first-load effect finds
    // `session.data` filled and returns. Gating only that one left the wait
    // guarding the path that in practice never runs.
    if (!configSettled) return;
    followedRef.current = viewAccount;
    // Async: loadStore's setData lands after its await, not in this body.
    void loadStore(viewAccount).catch(() => {});
  }, [viewAccount, data, loadStore, configSettled]);

  // The Sync itself lives app-level (the header's sync pill — one refresh
  // vocabulary); this page just reloads its store dump when a sync lands.
  useEffect(() => {
    if (syncEpoch === 0) return;
    // The config wait, a THIRD time — and this is the caller that usually
    // wins. The background account poll bumps the epoch within a second of
    // startup, so on any account this effect, not the first-load one, is what
    // fills `session.data`; gating the other two alone left the wait guarding
    // nothing on the common path. All three seed the same decode.
    if (!configSettled) return;
    // Async: loadStore's setData lands after its await, not in this body.
    void loadStore(viewAccount ?? undefined).catch((e) => setError(uiMsgFromError(t, e)));
    // viewAccount is deliberately not a dependency — the follower effect
    // above owns account switches; this one only reacts to finished syncs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncEpoch, loadStore, configSettled]);

  // Sync captures EVERY champion's stats, so no selection-driven capture is
  // needed. The silent gear-model check runs on whichever champion is shown.
  useEffect(() => {
    if (!champ || !data) return;
    assertGearParity(data, champ.id, {
      base: champ.base,
      artifactsBonus: champ.artifactsBonus,
    });
  }, [champ, data]);

  // Warm every roster avatar once per account load: served from the disk
  // icon index when offline (free), throttled by the shared limiter when the
  // game has to be asked — so the champion table is fully iconed, not a wall
  // of initials.
  const prefetchedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!data || prefetchedForRef.current === data.accountId) return;
    prefetchedForRef.current = data.accountId;
    for (const c of data.champions) void fetchIcon("hero", String(c.typeId));
  }, [data]);

  /** The three CHEAP background fetches below debounce for the same reason —
   *  a slider drag must not fire one request per pixel — and all three share
   *  the same exemption: a champion switch is not a drag, so it goes at once.
   *
   *  One hook EACH, not one shared: `useSubjectDebounce` consumes the switch
   *  on the first call, so a single instance would hand 0 ms to whichever
   *  effect ran first and the drag's full delay to the other two.
   *
   *  The fourth fetch — the Stats tab's ceiling scan — is deliberately NOT in
   *  this list: it must never go at 0 ms, and it yields on `CEILINGS_YIELD_MS`
   *  instead. See that constant. */
  const previewDelay = useSubjectDebounce(String(settingsOwner ?? ""), FETCH_DEBOUNCE_MS);
  const profilesDelay = useSubjectDebounce(String(settingsOwner ?? ""), FETCH_DEBOUNCE_MS);
  const effectRowsDelay = useSubjectDebounce(String(settingsOwner ?? ""), FETCH_DEBOUNCE_MS);

  // Pool preview from Rust — the same pool the run will search, debounced so
  // slider drags don't hammer the store decode (a champion switch does not
  // wait — see `useSubjectDebounce`). A champion's last counts stand while a
  // changed setting's are read, so the rail does not blink to "…" per edit.
  const [readPreview, setPreviewFor] = useKeyedResult<{ key: string; pool: PoolPreview | null }>({
    subjectOf: subjectOfLeadKey,
  });
  const previewKey = `${data?.accountId ?? ""}:${settingsOwner ?? ""}|${JSON.stringify(shownSettings)}`;
  const heldPreview = readPreview(previewKey);
  const preview = heldPreview?.pool ?? null;
  useEffect(() => {
    if (!data || settingsOwner == null) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      api
        .optimizerPoolPreview(
          data.accountId,
          settingsOwner,
          solverSettings(shownSettings, config?.optimizer, data),
        )
        .then((p) => {
          if (!stale) setPreviewFor(previewKey, { key: previewKey, pool: p });
        })
        .catch(() => {
          if (!stale) setPreviewFor(previewKey, { key: previewKey, pool: null });
        });
    }, previewDelay());
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [data, settingsOwner, shownSettings, config, previewKey, setPreviewFor, previewDelay]);

  // Per-stat reachable ceilings for the Stats tab — background single-stat
  // ghost runs Rust-side. A newer request or a starting Optimize run kills
  // the scan over there (`complete: false` → discard and retry, bounded);
  // old values keep showing until a fresh complete scan lands, so sliders
  // don't flicker.
  // Keyed by CHAMPION only: a settings change re-scans but deliberately keeps
  // the previous numbers on screen (dimmed) until the fresh scan lands, so the
  // sliders don't flicker. Switching champion reads null in the same render.
  const [readCeilings, setCeilingsFor] = useKeyedResult<{
    values: (number | null)[];
    ehp: number | null;
    ehpLowerBound: boolean;
  }>();
  const ceilingsKey = String(settingsOwner ?? "");
  const ceilings = readCeilings(ceilingsKey);
  const [ceilingsPending, setCeilingsPending] = useState(false);
  useEffect(() => {
    // The whole watch (`w.live`), not `running`: the backend refuses a
    // ceiling scan while ANY search is up (its `keep()` requires
    // `!running`), so gating on this champion's view of the run sent the
    // whole retry budget at a busy solver, stealing cores from the search.
    if (!data || settingsOwner == null || w.live) return;
    let stale = false;
    // In-flight flag for a fetch that starts on the next tick — not a
    // synchronous cascade, the timeout below owns the actual work.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCeilingsPending(true);
    const solver = () => solverSettings(shownSettings, config?.optimizer, data);
    const timer = window.setTimeout(async () => {
      // A preempted scan (`complete: false`) is NOT an answer, and the effect
      // will not re-run on its own — every input is unchanged. Shared, bounded
      // policy: `RETRY_ATTEMPTS` in src/uiSession.ts carries the reasoning.
      try {
        for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt++) {
          if (stale) return;
          if (attempt > 0) {
            await sleep(RETRY_DELAY_MS);
            if (stale) return;
          }
          // Cheapest tier first: the eight stat
          // ghosts land in seconds and show immediately; the time-capped
          // eHP ghost follows and may come back as a "≥" lower bound on
          // floored configs. No damage tier — misleading without the crit
          // context. The two tiers carry SEPARATE generation
          // tags Rust-side, so this chain cannot preempt itself.
          const stats = await api.optimizerStatCeilings(
            data.accountId,
            settingsOwner,
            solver(),
            "stats",
          );
          if (stale) return;
          if (!stats.complete) continue; // preempted — try again, bounded
          setCeilingsFor(ceilingsKey, { values: stats.values, ehp: null, ehpLowerBound: false });
          setCeilingsPending(false);
          const ehp = await api.optimizerStatCeilings(
            data.accountId,
            settingsOwner,
            solver(),
            "ehp",
          );
          // The stats tier already landed, so a preempted eHP leg costs only
          // its own cell — leave the eight that answered on screen.
          if (stale || !ehp.complete) return;
          setCeilingsFor(ceilingsKey, {
            values: stats.values,
            ehp: ehp.ehp,
            ehpLowerBound: ehp.ehpLowerBound,
          });
          return;
        }
        // Out of attempts: drop the dimming, or the stale numbers would read
        // as "still refreshing" forever.
        if (!stale) setCeilingsPending(false);
      } catch {
        if (!stale) setCeilingsPending(false);
      }
      // Never zero, and always above `FETCH_DEBOUNCE_MS`: the cheap reads
      // above must get their turn first, on a switch and on a drag alike.
    }, CEILINGS_YIELD_MS);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [data, settingsOwner, shownSettings, w.live, config, ceilingsKey, setCeilingsFor]);

  // Damage profiles of the champion's damaging skills vs the configured
  // enemy — feeds the Damage row's skill picker and the parking rules.
  // Enemy and mastery theorycraft settings change the compile, so they re-fetch.
  const [readProfiles, setProfilesFor] = useKeyedResult<SkillDamageProfile[]>();
  // The whole Scenario feeds the compile now — enemy sheet, HP at cast on
  // both sides, each side's picks, the board counts — so the key IS the
  // scenario, minus the one thing that never changes a profile (the pool
  // share). The per-effect Never/%/Always choices stay: they weigh the grant
  // stats folded into the sheet a skill is profiled on.
  const enemyKey = JSON.stringify({ ...shownSettings.damage, priority: 0 });
  // Her OWN picks are part of the key, not the word "real": re-syncing after
  // a respec leaves `settings.masteries` null on both sides, so a key that
  // only said "real" matched the cached rows and the card kept showing the
  // old picks' grants. SORTED, so the key names the
  // SET — toggling a node off and back on rebuilds the same picks in a
  // different order, which an unsorted key would re-fetch for nothing.
  const masteriesKey = [...(shownSettings.masteries ?? champ?.masteryIds ?? [])]
    .sort((a, b) => a - b)
    .join(",");
  // Aura + area change the compile exactly like the enemy does, so they take
  // part in the key — a changed aura must re-read, not show the old fight.
  // RESOLVED, the same way a run resolves it: the profile and effect rows must
  // read the fight the run scores, and the account's own Observatory levels
  // are half of that fight (a stored context carries only what was typed).
  const fightContext = useMemo(() => resolvedContext(shownSettings, data), [shownSettings, data]);
  const contextKey = JSON.stringify(fightContext);
  // The blessing and relic picks join the profiles' key: their stat lines
  // and grant stats fold into the sheet a skill's damage is profiled on.
  // …and the awakening rank, for the same reason: it folds into the sheet.
  // …and max level and ascension, which replaces the base sheet outright.
  const relicKey = `${shownSettings.blessingId ?? "own"}/${shownSettings.relicId ?? "own"}/${shownSettings.relicLevel ?? ""}/${shownSettings.blessingGrade ?? ""}/${shownSettings.maxAscended}/${shownSettings.ascendedLevel ?? ""}/${shownSettings.ascendedRank ?? ""}/${shownSettings.ascendedAscension ?? ""}/${JSON.stringify(shownSettings.stonePicks)}`;
  const profilesKey = `${data?.accountId ?? ""}:${settingsOwner ?? ""}:${enemyKey}:${masteriesKey}:${shownSettings.form}:${contextKey}:${relicKey}`;
  const profiles = readProfiles(profilesKey);
  // What on the Scenario tab is a theorycraft: its tab mark and the red
  // Theorycraft button read the same answer.
  const craft = scenarioCraft(settings, profiles, champ, topAscension);
  // What the tabs draw: the last answer for THIS champion while a refetch
  // runs, so the skill picker never drops to "…" on an enemy or skill edit.
  // The list holds both metamorph forms, so a form flip keeps it too.
  const shownProfiles = useLastGoodFor(profiles, `${data?.accountId ?? ""}:${settingsOwner ?? ""}`);
  useEffect(() => {
    if (!data || settingsOwner == null) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      api
        .optimizerSkillProfile(
          data.accountId,
          settingsOwner,
          solverSettings(shownSettings, undefined, data),
        )
        .then((p) => {
          if (!stale) setProfilesFor(profilesKey, p);
        })
        .catch(() => {
          if (!stale) setProfilesFor(profilesKey, []);
        });
    }, profilesDelay());
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- enemy/masteries via their key strings
  }, [
    data,
    settingsOwner,
    enemyKey,
    masteriesKey,
    shownSettings.form,
    profilesKey,
    setProfilesFor,
    profilesDelay,
  ]);

  // Combat-effects rows (Scenario tab): the champion's battle-proc mastery
  // grants vs the configured enemy — same re-fetch triggers as the
  // profiles, plus the scored skill (its AoE shape gates AoE-only grants).
  const [readEffectRows, setEffectRowsFor] = useKeyedResult<ChampionEffectRow[]>();
  const effectRowsKey = `${profilesKey}:${shownSettings.damage.skillTypeId ?? ""}`;
  const effectRows = readEffectRows(effectRowsKey);
  useEffect(() => {
    if (!data || settingsOwner == null) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      api
        .optimizerEffectRows(
          data.accountId,
          settingsOwner,
          solverSettings(shownSettings, undefined, data),
        )
        .then((r) => {
          if (!stale) setEffectRowsFor(effectRowsKey, r);
        })
        .catch(() => {
          if (!stale) setEffectRowsFor(effectRowsKey, []);
        });
    }, effectRowsDelay());
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- enemy/masteries via their key strings
  }, [
    data,
    settingsOwner,
    enemyKey,
    masteriesKey,
    shownSettings.damage.skillTypeId,
    shownSettings.form,
    effectRowsKey,
    setEffectRowsFor,
    effectRowsDelay,
  ]);

  // The SELECTED form's sheets must be captured — a Mythical scored on form
  // 2 with a pre-metamorph snapshot must block, never silently score form 1.
  const hasCapture =
    champ != null &&
    (settings.form === 2
      ? champ.alt?.base != null &&
        champ.alt?.totalBonus != null &&
        champ.alt?.artifactsBonus != null
      : champ.base != null && champ.totalBonus != null && champ.artifactsBonus != null);

  /** Why the picked champion cannot be run (or queued) right now. A LIVE
   *  search no longer blocks anything — the buttons morph into their Queue
   *  form instead, and the queue runs the cues in order. */
  const runBlockers: string[] = [];
  if (!data) runBlockers.push(t("optimizer.blockerNoVault"));
  if (data && !champ) runBlockers.push(t("optimizer.blockerNoChampion"));
  if (champ && isAbsentId(champ.id)) runBlockers.push(t("optimizer.blockerAbsent"));
  if (champ && !hasCapture)
    runBlockers.push(
      settings.form === 2 ? t("optimizer.blockerNoAltCapture") : t("optimizer.blockerNoCapture"),
    );
  // Only these settings' own count may block: the last one stands on the rail
  // while a change that may have filled the pool is read.
  if (data && heldPreview?.key === previewKey && preview?.report.total === 0)
    runBlockers.push(t("optimizer.blockerEmptyPool"));
  if (scoresNothing(settings)) runBlockers.push(t("optimizer.blockerNothingToScore"));

  /** This screen's cue context: the account, plus the two things only a
   *  screen with panels open can answer. Null before the account lands —
   *  there is nothing to cue against yet. */
  const cueCtx: CueContext | null = data
    ? {
        data,
        config,
        heroOf,
        t,
        // A clean loaded config cues BY NAME, so later edits to that config
        // still reach the run; a dirty one has no name that describes it.
        presetId: !dirty && loadedPresetId != null ? loadedPresetId : null,
        // The panels as they stand. They are ABOUT `championId`, so this is
        // only ever handed to a cue for her — every other champion's cue
        // reads her own document, exactly as the roster's does. Panels that
        // ARE her own document (the champion alone, not a team's copy of
        // her) go as null: the row reads that document when it runs, so a
        // setup saved after the cue still reaches the run. Asked by WHAT is
        // shown (a team with her in it — `loadMemberDoc`'s own test), never
        // by object identity: panels not yet re-pointed at her document
        // would fail an identity test and freeze whatever they held.
        settings: planMember != null ? settings : null,
      }
    : null;

  /** Cue the team on screen. A Custom scratch autosaves as a real team first
   *  (the queue only reads stored teams, and the run's subject deserves a
   *  name that can be found again); a team that never met Team setup gets
   *  its seeded plan written back. False = nothing to cue.
   *
   *  The teams `cueTeam` writes over are read from `session.data`, the copy
   *  `saveTeams` and `keepCustomAsTeam` write: this render's `data` may not
   *  yet hold a save that landed since, and a write spread over it would
   *  undo that save. */
  const queueTeamEntry = (group: GroupId): boolean => {
    if (!data) return false;
    const teamsNow = () => session.data?.teams ?? data.teams;
    if (customMode) {
      const id = keepCustomAsTeam(
        customTeamNameNow(
          session.customPlan,
          session.customPlace ? placeLabel(t, session.customPlace) : null,
          config,
          heroOf,
          data.teams,
        ),
        true,
      );
      if (id == null) return false;
      return cueTeam(id, { group, t, teams: teamsNow(), saveTeams });
    }
    if (shownTeamId == null || shownTeam == null) return false;
    return cueTeam(shownTeamId, { group, t, teams: teamsNow(), saveTeams });
  };

  /** WHAT IS ON SCREEN, as the queue asks about it: a stored team, the unsaved
   *  scratch (read by its members — it has no id yet), or one champion. A
   *  stored team with no plan yet is still that team: the queue reads its
   *  seeded members (`queuePlanOf`), so a queued one shows as kept. */
  const subjectOf: ReserveSubject | null = isTeam
    ? shownTeamId != null &&
      shownTeam != null &&
      (shownTeam.plan != null || shownPlan.members.length > 0)
      ? { kind: "team", teamId: shownTeamId }
      : shownPlan.members.length > 0
        ? { kind: "members", heroIds: shownPlan.members.map((m) => m.heroId) }
        : null
    : championId != null
      ? { kind: "single", heroId: championId }
      : null;
  const subjectKey = isTeam ? `team:${shownTeamId ?? ""}` : `hero:${championId ?? ""}`;
  const queueNow = queueSession.queue;
  /** WHERE KEEPING IT GOES — "Into" on the Run card. The user's pick for THIS
   *  subject, else where the subject already sits (so a kept subject stays
   *  lit), else the default: a lone champion into Solo, a team into the gear
   *  group last added to. A pick for a group that has since gone is no pick. */
  const intoGroup: GroupId = (() => {
    if (
      intoPick?.key === subjectKey &&
      (intoPick.group === SOLO || queueNow.groups.includes(intoPick.group))
    )
      return intoPick.group;
    const sits = subjectOf ? entriesOfSubject(subjectOf, queueNow)[0] : null;
    if (sits) return sits.group;
    return subjectOf ? defaultGroupFor(subjectOf) : SOLO;
  })();

  /** THE SUBJECT'S KEPT ENTRY in that group, if the queue already holds it.
   *  Then the subject makes no draft: the entry itself is lit in the rail,
   *  edits are to it, and the Run card reads "Kept in queue". A team is
   *  matched by id (the unsaved scratch has none and is never kept); a lone
   *  champion by her own single entry. The same subject in ANOTHER group is a
   *  different question, so picking that group makes a draft again. */
  const subjectKept: QueueEntry | null =
    subjectOf && subjectOf.kind !== "members"
      ? entryOfKindFor(subjectOf, queueNow, intoGroup)
      : null;

  /** Why the press cannot keep the subject: the champion's run blockers. A
   *  team is never blocked here — its members are checked when they run. */
  const keepBlocked = !isTeam && runBlockers.length > 0;

  /** What keeping a TEAM will mean for champions an earlier entry of the
   *  group already builds: they keep that build and sit
   *  the run out. Never a block — the press's hover says who is built above.
   *  A lone champion another entry of a gear group holds is refused, and the
   *  hover says who holds her. */
  const keepHint = (() => {
    if (!data || !subjectOf || subjectKept) return undefined;
    const heroName = (id: number) =>
      champDisplayShortName(
        data.champions.find((c) => c.id === id),
        heroOf,
        t,
      );
    if (!isTeam) {
      const clash = canCue(subjectOf, queueNow, data.teams, intoGroup);
      return clash ? reserveClashLabel(clash, data.teams, heroName, t) : undefined;
    }
    return builtAboveLabel(subjectOf, queueNow, data.teams, intoGroup, heroName, t);
  })();
  const keepRefused = !isTeam && subjectOf != null && !subjectKept && keepHint != null;

  /** KEEP IN QUEUE: the subject becomes a real entry in the group the Run card
   *  names. False = no entry was added: it is kept already, or there is
   *  nothing to keep. */
  const keepSubject = (): boolean => {
    if (subjectKept || keepBlocked) return false;
    if (isTeam) return queueTeamEntry(intoGroup);
    if (championId == null || !cueCtx) return false;
    return cueChampion(championId, { group: intoGroup }, cueCtx).ok;
  };

  /** The Run card's "Into" list: Solo, then each gear group with the
   *  champions it holds (in run order) as small faces, and "New group" as a
   *  pick of its own. */
  const intoOption: IntoOption = {
    label: groupName(queueNow, intoGroup, t),
    value: intoGroup,
    groups: [SOLO, ...queueNow.groups].map((g) => ({
      id: g,
      label: groupName(queueNow, g, t),
      solo: g === SOLO,
      faces: entriesOf(queueNow, g).flatMap((e): IntoFace[] => {
        if (e.kind === "single") {
          const champ = data?.champions.find((c) => c.id === e.heroId);
          return champ
            ? [{ champ: rosterRowOf(champ, heroOf), source: { k: "copy", heroId: champ.id } }]
            : [];
        }
        const team = data?.teams.teams[e.teamId] ?? null;
        return queueMemberIds(team).flatMap((heroId): IntoFace[] => {
          const champ = data?.champions.find((c) => c.id === heroId);
          return champ
            ? [{ champ: rosterRowOf(champ, heroOf), source: memberSource(team, champ) }]
            : [];
        });
      }),
    })),
    onPick: (g) => setIntoPick({ key: subjectKey, group: g === NEW_GROUP ? addGroup() : g }),
  };

  /** THE DRAFT: the subject on screen, as a waiting row the rail draws last in
   *  its group and dimmed. Derived on every render from the subject and the
   *  queue — stored nowhere, so a reload or a browse can never leave a stale
   *  one. It joins the queue only through `keepSubject` (Keep, or ▶ via
   *  `QueueCtx.keepDraft`). The unsaved scratch team is drawn from a stand-in
   *  team (`draftTeam`) the rail reads in place of a stored one; keeping it
   *  stores it as an unnamed team, as Keep does. */
  const scratchKey = "draft:scratch";
  const draftTeam: Team | null =
    data && isTeam && shownTeamId == null && !subjectKept
      ? newTeam(
          customTeamNameNow(
            session.customPlan,
            session.customPlace ? placeLabel(t, session.customPlace) : null,
            config,
            heroOf,
            data.teams,
          ),
          data.teams,
          { unnamed: true, plan: shownPlan, place: session.customPlace },
        )
      : null;
  const draftEntry: QueueEntry | null = (() => {
    if (!data || subjectKept || keepBlocked || keepRefused) return null;
    if (isTeam) {
      if (shownTeamId == null && !draftTeam) return null;
      if (shownTeamId != null && !shownTeam) return null;
      const teamId = shownTeamId ?? scratchKey;
      return newTeamEntry(`draft:${teamId}`, teamId, intoGroup);
    }
    if (championId == null) return null;
    return newSingleEntry(`draft:${championId}`, championId, intoGroup);
  })();
  /** EMPTY THE PAGE: no champion, no team, so no draft. What removing the
   *  subject's row leaves when the queue has no other row to show. Not through
   *  `setSubject`, whose NO TEAM pick brings the scratch back. */
  const clearSubject = () => {
    setTeamId(null);
    setChampionId(null);
    clearOutcome();
    rememberUi({ subjectEmpty: true });
  };
  // What ▶ calls first (`QueueCtx.keepDraft`): read through a ref, because the
  // run context is built far above and outlives renders.
  useEffect(() => {
    // The kept entry joins at the END of its group, so it is the last one there.
    keepDraftRef.current = () =>
      draftEntry != null && keepSubject()
        ? (entriesOf(queueSession.queue, intoGroup).slice(-1)[0]?.id ?? null)
        : null;
    // A row out of the rail. When it is the subject (the lit entry, or the
    // draft, which is not in the queue), the row after it takes the screen,
    // else the one before, else nothing.
    removeRowRef.current = (entryId) => {
      const isDraft = draftEntry?.id === entryId;
      const subject = isDraft || subjectKept?.id === entryId;
      const rows = draftEntry
        ? queueWithDraft(queueSession.queue, draftEntry).entries
        : queueSession.queue.entries;
      const next = subject ? subjectAfterRemove(rows, entryId) : null;
      if (!isDraft) removeEntry(entryId);
      if (!subject) return;
      if (next == null) clearSubject();
      else if (next.kind === "team") setSubject({ teamId: next.teamId });
      else setSubject({ championId: next.heroId, teamId: null });
    };
  });

  /** An ORPHAN search (reattached after a webview reload, no drive loop)
   *  ended from the queue card's transport: ■ drops it, ⏭ keeps the best
   *  found so far. A queue-driven search never comes here — the transport
   *  routes it through the queue's own gestures. The done-event adopts
   *  whatever the search found either way; this tags HOW it ended, so
   *  the Results tab reads "finished" only when Finish was pressed on a
   *  converged run. */
  const stopOrphan = (finish: boolean) => {
    session.stoppedConverged = finish && w.converged;
    void api.optimizerCancel();
  };

  // NOTE: the score-display MODE used to be mirrored here — a hand copy of
  // Rust's ghost gating (`stat_potentials` in `crates/optimizer/src/lib.rs`)
  // that had to agree with it exactly, and drifted from it twice. It is gone:
  // `scoreScale` reads the mode off the builds' own scores, which cannot
  // disagree with the code that produced them. Do not reintroduce a predicate
  // over `settings` here — the settings on screen are not necessarily the
  // ones that scored the results being shown, which was the whole defect.
  const constraints =
    settings.stats.filter((c) => c.min != null || c.max != null || c.priority > 0).length +
    (settings.ehpPriority > 0 ? 1 : 0) +
    (settings.damage.priority > 0 ? 1 : 0);
  /** Whose numbers the page currently holds. A run streams its progress for
   *  ONE champion, and the queue keeps running while the user clicks another
   *  team member — so every number the run produced (its builds AND the two
   *  reference values beside them) is only ever about `outcomeChampion`.
   *  Read against anyone else it is not stale, it is someone else's. */
  const outcomeIsMine = session.outcomeChampion === championId;
  const showBuilds = outcome && outcomeIsMine ? outcome.builds : [];

  // THE TAB BOX KEEPS ITS SCROLL, per tab, across a champion switch and a
  // tab switch (`useKeptScroll`). The box itself is keyed by the tab and
  // survives the switch, but its content is rebuilt for the new champion.
  const tabBoxRef = useRef<HTMLDivElement | null>(null);
  const [keepTabRef, keepTabScroll] = useKeptScroll(`optimizer/${tab}`, championId);
  const setTabBox = useCallback(
    (el: HTMLDivElement | null) => {
      tabBoxRef.current = el;
      keepTabRef(el);
    },
    [keepTabRef],
  );
  /** The run's own snapshots, read through the same ownership rule: the
   *  settings it was scored under, its score mode, and its provenance ("Ran
   *  …, N pieces searched"). A foreign run's provenance tagged a time and a
   *  duration over a champion who had never been optimized, directly above
   *  "No results yet". Defined here, above every reader. */
  const viewOutcome = outcomeIsMine ? outcome : null;
  const viewOutcomeSettings = outcomeIsMine ? outcomeSettings : null;
  const viewOutcomeMeta = outcomeIsMine ? outcomeMeta : null;

  /** HAS THE RUN'S OWN INPUT MOVED? — the digest of
   *  the run's settings against the account as it stands now, beside the
   *  one the run carries. "The vault changed" said yes to a piece upgraded
   *  on somebody else and to the very build this run found being put on; this
   *  says yes only when a candidate, her sheet or the scoring did move.
   *  Null = cannot tell (a run stored before the digest, or a failed ask),
   *  and the band then reads the old vault tag. A run WITH a digest whose
   *  answer is still on its way reads "not moved": falling back to the vault
   *  tag meanwhile flashed the warning on every open and every sync for the
   *  very case this exists for — her own build put on. A refetch for the
   *  same run keeps the last answer (`subjectOf`) rather than going blind. */
  const [readDigest, setDigestFor, digestSettled] = useKeyedResult<string | null>({
    subjectOf: runOfDigestKey,
  });
  const runDigest = viewOutcomeMeta?.inputDigest ?? null;
  const digestSettings = useMemo(
    () =>
      runDigest != null && viewOutcomeSettings != null && data != null
        ? inputDigestSettings(viewOutcomeSettings, data, viewOutcomeMeta?.teamBounds)
        : null,
    [runDigest, viewOutcomeSettings, data, viewOutcomeMeta?.teamBounds],
  );
  // Everything the answer can depend on: the account as loaded (a sync or a
  // tag edit reloads it) and the settings resolved against it. The subject
  // (before the first `|`) is the run; the rest is its epoch.
  const digestKey = useMemo(
    () =>
      digestSettings != null && data != null && championId != null
        ? `${data.accountId}:${championId}:${runDigest}|${data.lastSyncMs}:${data.gearChangedMs}:${JSON.stringify(digestSettings)}`
        : "",
    [digestSettings, data, championId, runDigest],
  );
  const nowDigest = readDigest(digestKey);
  useEffect(() => {
    if (digestKey === "" || !data || championId == null || !digestSettings) return;
    let stale = false;
    api
      .optimizerInputDigest(data.accountId, championId, digestSettings)
      .then((d) => {
        if (!stale) setDigestFor(digestKey, d);
      })
      .catch(() => {
        if (!stale) setDigestFor(digestKey, null);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names every input
  }, [digestKey, setDigestFor]);
  const inputsMoved =
    runDigest != null && !digestSettled(digestKey) ? false : inputsMovedSince(runDigest, nowDigest);

  // Results FOLLOW the form toggle: switching forms
  // changes the base stats, and that is what the Results table stands on. So
  // the SAME run's builds — same gear, same ranking — are re-derived on the
  // toggled form's sheet, Rust-side by the search's own functions (percent
  // lines multiply the base; no frontend shift of the numbers is honest). Only
  // when the run's form and the header's differ; a live run stays as it is.
  // Keyed on the run (its finish tag) and the form asked for, so a toggle
  // back reads the run's own numbers again in the same render.
  const [readAdapted, setAdaptedFor] = useKeyedResult<{
    builds: SolverBuild[];
    currentDamage: number | null;
  }>();
  const runForm = viewOutcomeSettings?.form ?? null;
  const adaptKey =
    outcome != null &&
    !running &&
    showBuilds.length > 0 &&
    runForm != null &&
    runForm !== settings.form &&
    data != null &&
    championId != null
      ? `${data.accountId}:${championId}:${settings.form}:${viewOutcomeMeta?.finishedMs ?? 0}:${showBuilds.length}`
      : "";
  const adapted = adaptKey ? readAdapted(adaptKey) : null;
  useEffect(() => {
    if (!adaptKey || !data || championId == null || !viewOutcome || !viewOutcomeSettings) return;
    let stale = false;
    // The RUN's settings on the toggled form — masteries, theorycraft and
    // fight as scored, only the sheet swapped. The Damage skill belongs to a
    // form's kit, so it comes from the per-form memory (that form's last
    // pick, else its A1), exactly as the header toggle would set it.
    const skill = data.formSkills[String(championId)]?.[String(settings.form)] ?? null;
    const onForm: OptimizerSettings = {
      ...viewOutcomeSettings,
      form: settings.form,
      damage: { ...viewOutcomeSettings.damage, skillTypeId: skill },
    };
    api
      .optimizerRetotalBuilds(
        data.accountId,
        championId,
        solverSettings(onForm, config?.optimizer, data),
        viewOutcome.builds,
      )
      .then((r) => {
        if (!stale) setAdaptedFor(adaptKey, r);
      })
      // A sheet that cannot be built (no alt capture yet) leaves the run's
      // own numbers on screen, on the run's own form.
      .catch(() => {});
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names every input
  }, [adaptKey, setAdaptedFor]);
  /** What the Results table shows: the run re-derived on the toggled form once
   *  that has landed, else the run as it was — and, either way, the FORM
   *  those numbers stand on, so the reference row reads the same sheet. */
  const viewBuilds = adapted?.builds ?? showBuilds;
  const viewForm = adapted ? settings.form : (runForm ?? settings.form);
  // EVERYTHING the Results tab says about "the run" follows the same
  // ownership rule its builds do (a queue optimizing
  // other champions kept updating the screen of the one being looked at).
  // The page holds ONE outcome and the queue overwrites it per champion, so
  // read against anyone else these are not stale — they are someone else's,
  // and a champion with no run of her own must say exactly that.
  //
  // The reference row's own numbers included: with no builds to divide by,
  // a foreign score printed raw (the ten-digit cell in that report).
  const viewCurrentDamage = adapted ? adapted.currentDamage : outcomeIsMine ? currentDamage : null;
  const storedCurrentScore = outcomeIsMine ? currentScore : null;
  /** The live settings moved past the run's — but the form and its skill are
   *  a VIEW now (the table follows them), so a toggle alone is not a change.
   *
   *  The live side is `shownSettings`, never the champion's bare document: a
   *  team member RUNS her setup with the team's shared scenario laid over it
   *  (`resolveSettings` → `mergeTeamSettings`, the same overlay her panels
   *  render), so the stored run carries the merged fight while her own
   *  document does not. Comparing against the unmerged one reported a change
   *  on every linked member whose team enemy or aura differed from hers —
   *  the moment her run landed, on a run nobody had touched since. */
  const settingsMovedOn = useMemo(() => {
    if (!viewOutcomeSettings) return false;
    if (viewOutcomeSettings.form === shownSettings.form)
      return settingsDiffer(viewOutcomeSettings, shownSettings, freshSettings());
    const neutral = (s: OptimizerSettings) => ({
      ...s,
      form: 0,
      damage: { ...s.damage, skillTypeId: null },
    });
    return settingsDiffer(neutral(viewOutcomeSettings), neutral(shownSettings), freshSettings());
  }, [viewOutcomeSettings, shownSettings, freshSettings]);

  /** THE REFERENCE ROW, RE-SCORED WHEN HER GEAR MOVES.
   *
   *  The row's score describes the loadout she wore when the run finished —
   *  and equipping one of that run's own builds changes exactly that. The
   *  stored number then belongs to gear she is not wearing, while the
   *  headline ("nothing beat your current gear") and the gain ("+18%") go on
   *  dividing by it. Equipping from the Results card, the queue rail, or the
   *  queue's own auto-equip all land here, because the KEY watches the GEAR
   *  rather than the act: whatever moved a piece, the fingerprint changes.
   *
   *  Her equipped ids and nothing else — the same reading `rosterDamage`
   *  fingerprints for the same reason ("ids alone are what tell a SWAP
   *  apart, which is the equip case this is here for"). Slot-sorted, so a
   *  stable loadout is a stable string.
   *
   *  ASKED ONLY WHILE THE DIVISORS STILL DESCRIBE THE RULES. Potentials
   *  measure one pool under one set of settings; past a settings edit a score
   *  against them is a fraction of a ceiling nobody is aiming at, so the key
   *  goes empty and the row keeps the run's own number — which the stale
   *  banner is already telling the user to re-run. A run stored before the
   *  divisors were kept has none, and is left exactly as it was.
   *
   *  THE DIVISORS ARE PART OF THE KEY, not merely a precondition of it.
   *  `session.potentials` is module state three paths reassign — the finish
   *  handler, the interim top event, and loading a stored run — so an
   *  interim event landing between this effect being scheduled and its body
   *  running would score her gear against a DIFFERENT pass's ceiling and
   *  cache that number under this run's key. Naming them in the key makes
   *  that impossible: a divisor change is a new question, not a silent
   *  answer to the old one. */
  const wornPotentials = outcomeIsMine && !running && !settingsMovedOn ? session.potentials : null;
  const wornKey =
    data != null &&
    championId != null &&
    wornPotentials != null &&
    viewOutcomeSettings != null &&
    champ != null
      ? `${data.accountId}:${championId}:${viewOutcomeMeta?.finishedMs ?? 0}:${[
          ...wornPotentials.stats,
          wornPotentials.ehp,
          wornPotentials.damage,
        ].join("/")}:${Object.keys(champ.equipped)
          .sort()
          .map((slot) => `${slot}:${champ.equipped[slot]}`)
          .join(",")}`
      : "";
  const [readWornScore, setWornScoreFor] = useKeyedResult<number>();
  const rescoredWorn = wornKey ? readWornScore(wornKey) : null;
  useEffect(() => {
    if (!wornKey || !data || championId == null || !viewOutcomeSettings || !wornPotentials) return;
    const potentials = wornPotentials;
    let stale = false;
    api
      .optimizerScoreWorn(
        data.accountId,
        championId,
        solverSettings(viewOutcomeSettings, config?.optimizer, data),
        potentials,
      )
      .then((score) => {
        if (!stale) setWornScoreFor(wornKey, score);
      })
      // A sheet the backend cannot build (no capture yet) leaves the run's
      // own number on screen — the same fallback the form adapter takes.
      .catch(() => {});
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names every input
  }, [wornKey, setWornScoreFor]);
  /** The re-scored row once it lands, else the run's own. Both are measured
   *  by the same function against the same divisors, so they are the same
   *  quantity — one is simply about the gear she wears NOW. */
  const viewCurrentScore = rescoredWorn ?? storedCurrentScore;

  /** What the Results tab's builds were scored under; before a run, what one
   *  would be: the team's shared setup laid over a member's own. */
  const scoredWith = viewOutcomeSettings ?? shownSettings;
  /** THE TEAM'S SAVED GEAR beside the worn one: the entry of the team being
   *  optimized, so a champion alone, or in the unsaved draft, has none.
   *  `[1]` is that gear as it stood before it was first saved over while
   *  she is queued (`OptimizerQueue.savedBefore`), kept while it differs
   *  from the gear saved now: a run that saves its best build as saved gear
   *  (or the user) changed it, and the builds are still read against what
   *  was there before. The page re-renders on every queue change. */
  const savedBeforeCopy =
    shownTeamId != null && championId != null ? savedBeforeOf(shownTeamId, championId) : null;
  const savedRefs = useMemo(() => {
    if (data == null || championId == null) return [null, null] as const;
    const pieces = pieceIndex(data.pieces);
    const now = savedGearOfMember(shownTeam, championId, pieces);
    return [now, savedGearBefore(shownTeam, championId, savedBeforeCopy, pieces, now)] as const;
  }, [data, championId, shownTeam, savedBeforeCopy]);
  const [savedGear, savedBeforeGear] = savedRefs;
  /** The run's divisors score it like the worn gear. A live run's are not
   *  settled yet, so its score waits for the end. */
  const savedPotentials = outcomeIsMine && !running ? session.potentials : null;
  const savedKey =
    tab === "results" && data != null && (savedGear != null || savedBeforeGear != null)
      ? `${data.accountId}:${championId}|${JSON.stringify([
          data.lastSyncMs,
          viewForm,
          savedGear?.ids,
          savedBeforeGear?.ids,
          savedPotentials,
          scoredWith,
        ])}`
      : "";
  type SavedAnswer = { build: SolverBuild; score: number | null } | null;
  const [readSaved, setSavedFor, savedSettled] = useKeyedResult<{
    refs: readonly [SavedAnswer, SavedAnswer];
    currentDamage: number | null;
  }>({ subjectOf: runOfDigestKey });
  useEffect(() => {
    if (!savedKey || !data || championId == null) return;
    const gears = savedRefs.flatMap((g) => (g ? [g] : []));
    let stale = false;
    // Both gears in ONE call, in order: the saved one, then the one before.
    const ask = (s: OptimizerSettings, potentials: Potentials | null) =>
      api.optimizerRetotalBuilds(
        data.accountId,
        championId,
        solverSettings(s, config?.optimizer, data),
        gears.map((g) => gearAsBuild(g.ids)),
        gears.flatMap((g) => g.gone).map(toSolverPiece),
        potentials,
      );
    // The numbers stand on the form shown, the score on the run's own, as
    // the ranked builds' do.
    const onForm =
      viewForm === scoredWith.form
        ? scoredWith
        : {
            ...scoredWith,
            form: viewForm,
            damage: {
              ...scoredWith.damage,
              skillTypeId: data.formSkills[String(championId)]?.[String(viewForm)] ?? null,
            },
          };
    Promise.all([ask(onForm, null), savedPotentials ? ask(scoredWith, savedPotentials) : null])
      .then(([shown, scored]) => {
        if (stale) return;
        let at = 0;
        const answers = savedRefs.map((g): SavedAnswer => {
          if (!g) return null;
          const i = at++;
          const build = shown.builds[i];
          return build ? { build, score: scored?.builds[i]?.score ?? null } : null;
        });
        setSavedFor(savedKey, {
          refs: [answers[0]!, answers[1]!],
          currentDamage: shown.currentDamage,
        });
      })
      // No sheet to build it on: no row.
      .catch(() => {
        if (!stale) setSavedFor(savedKey, { refs: [null, null], currentDamage: null });
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names every input
  }, [savedKey, setSavedFor]);
  const savedAnswers = savedKey ? readSaved(savedKey) : null;
  const refRow = (gear: SavedGear | null, i: 0 | 1) => {
    const answer = savedAnswers?.refs[i] ?? null;
    return gear && !(savedSettled(savedKey) && answer == null)
      ? { ...gear, build: answer?.build ?? null, score: answer?.score ?? null }
      : null;
  };
  const savedRow = refRow(savedGear, 0);
  const savedBeforeRow = refRow(savedBeforeGear, 1);

  /** THE DAMAGE COLUMN WITHOUT A DAMAGE AIM. Every champion's table shows
   *  Damage; a run that did not aim at it is read against the one enemy the
   *  roster's Damage column uses (Settings, no aura or area), with her picked
   *  skill. Only the LISTED rows are asked for — the builds shown and the
   *  saved gears — never the run's other candidates: one retotal call. */
  const plainDamage = !usesDamage(scoredWith);
  const plainRows = [
    ...viewBuilds,
    ...(savedRow?.build ? [savedRow.build] : []),
    ...(savedBeforeRow?.build ? [savedBeforeRow.build] : []),
  ];
  const plainEnemy = useMemo(() => enemyDefaults(config), [config]);
  const plainKey =
    tab === "results" &&
    plainDamage &&
    !running &&
    data != null &&
    championId != null &&
    champ != null &&
    // The saved gears land first, so the rows are asked for in one call.
    (savedKey === "" || savedSettled(savedKey))
      ? `${data.accountId}:${championId}|${JSON.stringify([
          data.lastSyncMs,
          viewForm,
          plainEnemy,
          scoredWith.damage.skillTypeId,
          plainRows.map((b) => [b.piece_ids, b.ascends, b.shapes]),
        ])}`
      : "";
  const [readPlain, setPlainFor, plainSettled] = useKeyedResult<{
    damage: (number | null)[];
    current: number | null;
  } | null>();
  useEffect(() => {
    if (!plainKey || !data || championId == null) return;
    let stale = false;
    const skillTypeId =
      viewForm === scoredWith.form
        ? scoredWith.damage.skillTypeId
        : (data.formSkills[String(championId)]?.[String(viewForm)] ?? null);
    const plain: OptimizerSettings = {
      ...scoredWith,
      form: viewForm,
      damage: { ...defaultDamage(plainEnemy), skillTypeId },
      context: defaultContext(),
    };
    api
      .optimizerRetotalBuilds(
        data.accountId,
        championId,
        solverSettings(plain, config?.optimizer, data),
        plainRows,
        [savedGear, savedBeforeGear].flatMap((g) => g?.gone ?? []).map(toSolverPiece),
      )
      .then((r) => {
        if (!stale)
          setPlainFor(plainKey, {
            damage: r.builds.map((b) => b.damage ?? null),
            current: r.currentDamage,
          });
      })
      // No sheet to read it on: the cells say "no value", not "on its way".
      .catch(() => {
        if (!stale) setPlainFor(plainKey, null);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names every input
  }, [plainKey, setPlainFor]);
  const plainAnswer = plainKey ? readPlain(plainKey) : null;
  /** Still on its way: the Damage cells show the pending mark. */
  const damagePending = plainDamage && !(plainKey !== "" && plainSettled(plainKey));
  const plainDamageAt = (i: number) => plainAnswer?.damage[i] ?? null;
  const tableBuilds = plainDamage
    ? viewBuilds.map((b, i) => ({ ...b, damage: plainDamageAt(i) }))
    : viewBuilds;
  const withPlain = <G extends { build: SolverBuild | null }>(g: G | null, i: number): G | null =>
    plainDamage && g?.build ? { ...g, build: { ...g.build, damage: plainDamageAt(i) } } : g;
  const tableSaved = withPlain(savedRow, viewBuilds.length);
  const tableSavedBefore = withPlain(savedBeforeRow, viewBuilds.length + (savedRow?.build ? 1 : 0));
  const tableCurrentDamage = plainDamage
    ? (plainAnswer?.current ?? null)
    : (viewCurrentDamage ?? savedAnswers?.currentDamage ?? null);

  // ------------------------------- render -----------------------------------

  /** The champion's whole setup back to the factory: HER panels, never Team
   *  setup — a linked card is the team's (`rewriteSettings`, the guard every
   *  panel reset already passes through). */
  const resetAll = async () => {
    if (
      await confirm({
        // One whole question per case: a named champion reads as a name, an
        // unnamed one changes the sentence rather than a word slotted into it.
        title:
          pickedRow?.name == null
            ? t("optimizer.resetAllTitleUnnamed")
            : t("optimizer.resetAllTitle", {
                name: markName(nameWithCopy(pickedRow.name, pickedRow)),
              }),
        detail: t("optimizer.resetAllDetail"),
        action: t("common.reset"),
      })
    )
      changeSettings(rewriteSettings(freshSettings()));
  };
  /** Team setup AND every member back to the factory. */
  const resetTeam = async () => {
    if (
      !(await confirm({
        title:
          shownTeam == null || shownTeam.unnamed
            ? t("optimizer.resetTeamTitleUnnamed")
            : t("optimizer.resetTeamTitle", { name: markName(shownTeam.name) }),
        detail: t("optimizer.resetTeamDetail", { team: t("optimizer.tabTeam") }),
        action: t("common.reset"),
      }))
    )
      return;
    const fresh = freshSettings();
    patchShownPlan((p) =>
      Object.assign(p, shownTeamId == null ? defaultAdHocPlan() : defaultTeamPlan(), {
        // The roster stays — for the scratch it IS the draft. Each member
        // starts over at the factory, the way her own Reset would leave her.
        members: p.members.map((m) => ({
          ...newTeamMember(m.heroId),
          settings: structuredClone(fresh),
        })),
      }),
    );
    // Team setup's cards are seeded once per mount; the plan was rewritten
    // underneath them, so remount (the re-aim's own trick). The shown
    // member's panels follow on their own: the selection effect reloads her
    // document whenever the plan changes.
    setAimEpoch((n) => n + 1);
  };

  // Still reading the account: the whole page waits, not a header around a
  // hole.
  if (!data && storeLoading) return <PageLoading label={t("optimizer.loadingStore")} />;

  return (
    // On a phone the page is the one box that scrolls; the subject, the
    // team bar and the tab strip stay pinned (`docs/ui-rules.md`).
    <Stack spacing={1.5} sx={{ height: "100%", [`html[${TOUCH_ATTR}] &`]: { height: "auto" } }}>
      <HeadBand off={!shape.phone}>
        <Stack spacing={1.5}>
          {/* header row */}
          {/* ONE line at 1100px: the config button gives way to its floor. */}
          <Stack
            direction="row"
            spacing={1.5}
            sx={{
              alignItems: "center",
              flexWrap: "nowrap",
              position: "relative",
              // A phone gives the subject a line of its own, so her
              // name is read whole; the verbs follow on the next.
              [`html[${TOUCH_ATTR}] &`]: {
                flexWrap: "wrap",
                gap: CONTROLS.gap.toolbar,
                "& > :not(style) ~ :not(style)": { ml: 0 },
              },
            }}
          >
            {/* THE SUBJECT — one control for what the page is about, because the
            champion and the team are one fact (the `setSubject` invariant).
            They were two buttons side by side, and two buttons is what let
            them contradict each other on screen.

            With a TEAM up it shows the team's NAME over its PLACE, and the
            members as a face strip with the one on screen lit — the strip is
            a row's identity everywhere else in the app, so the button names
            the team once and lets the faces say who is in it. Clicking a
            face switches member, which is why the opener cannot be a Button
            wrapping the strip: a button inside a button is invalid, so the
            faces and the opener are SIBLINGS inside one framed box.

            With ONE champion there is nothing else to say, so it keeps the
            old anatomy: her portrait, her name, her faction and level.

            The metamorph-form square stays JOINED to the right edge,
            hence the zero-gap wrapper. */}
            <Stack
              direction="row"
              // Narrower than the subject, it gives.
              sx={{
                alignItems: "center",
                flex: "0 1 auto",
                minWidth: 0,
                // A phone keeps her NAME on the picker: the whole first line.
                [`html[${TOUCH_ATTR}] &`]: { flex: "1 1 100%" },
              }}
            >
              <Box
                sx={{
                  ...subjectFrameSx(),
                  width: CONTROLS.slots.optimizerSubject,
                  maxWidth: "100%",
                  minWidth: 0,
                  height: CONTROLS.champPickerHeight,
                  // A phone's line is the picker's and the lock's: the
                  // picker gives way, or the lock hangs past the page's edge
                  // and the page scrolls sideways.
                  [`html[${TOUCH_ATTR}] &`]: { flexShrink: 1 },
                }}
              >
                {isTeam ? (
                  <FaceStrip
                    champs={fieldMembers.map(
                      (m) => pickerById.get(m.heroId) ?? absentFace(m.heroId),
                    )}
                    size={CONTROLS.avatar.pickRow}
                    // Known team: each member with the subject team's saved gear
                    // (Saved | Now); the draft keeps none, so her current state.
                    // A member not on this account: her type's card.
                    sourceOf={(face, i) => {
                      const heroId = fieldMembers[i]?.heroId;
                      return memberSource(shownTeam, {
                        id: heroId != null && pickerById.has(heroId) ? heroId : null,
                        typeId: face.typeId,
                      });
                    }}
                    // NO LIT FACE. The strip is the
                    // team's IDENTITY here — who is in it — and the member on
                    // screen is already marked one row below, on the chip that
                    // carries her name. Saying it twice
                    // in two different visual languages, a ring up here and a
                    // pressed chip down there, is one cue too many.
                    //
                    // The faces stay PRESSABLE: clicking one is still the short
                    // way to switch member, and it costs nothing to leave in.
                    // By INDEX, because the strip's champs ARE this member list
                    // drawn in its order, so the host's own list answers without
                    // the strip handing back something identifiable.
                    onFaceClick={(_c, i) => {
                      const heroId = fieldMembers[i]?.heroId;
                      if (heroId == null) return;
                      setSubject({ championId: heroId });
                      // Team setup lights no face (it is about the team, not a
                      // member), so following a pick there would be invisible —
                      // the same kick the member chips do.
                      if (tab === "team") setPickedTab("stats");
                    }}
                  />
                ) : pickedRow ? (
                  <ChampFace
                    champ={pickedRow}
                    name={pickedRow.name ?? ""}
                    source={memberSource(shownTeam, pickedRow)}
                  >
                    <ChampAvatar champ={pickedRow} size={CONTROLS.avatar.table} stars />
                  </ChampFace>
                ) : null}
                {/* The OPENER: everything but the faces. It carries the whole
                control's label, so a screen reader hears one name for it
                however the two halves are drawn. */}
                <ButtonBase
                  onClick={() => {
                    lastActedRef.current = null;
                    setPickerOpen(true);
                  }}
                  aria-label={t("optimizer.subject")}
                  sx={subjectOpenerSx()}
                >
                  <Box sx={{ minWidth: 0, textAlign: "left", flex: 1 }}>
                    {/* The accent sits BESIDE the name, not inside it: the name
                    is a `noWrap` text run, and a dot in there is laid out as
                    part of the text rather than as a mark against it. */}
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: CONTROLS.gap.toolbar,
                        minWidth: 0,
                      }}
                    >
                      {isTeam && shownTeam && <ColorDot color={shownTeam.color} />}
                      <TruncatedText
                        variant="body"
                        component="p"
                        // An UNNAMED team reads as one wherever its name shows —
                        // the stored kind AND the scratch, which has no stored
                        // team behind it at all and was reading upright.
                        sx={{
                          fontWeight: 600,
                          ...(isTeam && (shownTeam?.unnamed ?? true) ? UNNAMED_TEXT : {}),
                        }}
                        text={
                          isTeam
                            ? // NO COUNT: the faces beside
                              // this label already say how many, and a number that
                              // repeats them is a number to keep in step.
                              (shownTeam?.name ?? t("teamMode.adHocTeam"))
                            : pickedRow
                              ? `${nameWithCopy(pickedRow.name ?? "", pickedRow)}${pickedRow.empower > 0 ? ` +${pickedRow.empower}` : ""}`
                              : t("optimizer.pickAChampion")
                        }
                      />
                    </Box>
                    <TruncatedText
                      variant="hint"
                      text={
                        isTeam
                          ? // NOTHING where there is no place yet:
                            // the line is the team's place, and a team that has not
                            // picked one has nothing to say on it.
                            ((shownPlace && placeLabel(t, shownPlace)) ?? "")
                          : pickedRow
                            ? // The em dash is a placeholder glyph, not a word.
                              `${pickedRow.faction ? factionLabel(pickedRow.faction) : NO_VALUE} · ${t("optimizer.levelPrefix")} ${pickedRow.level}`
                            : ""
                      }
                    />
                  </Box>
                  <ArrowDropDownRounded />
                </ButtonBase>
              </Box>
              {/* Its slot is always reserved, so picking a Mythical no longer
            re-flows every control to its right.
            A TEAM has no form toggle here: every member's chip in the team
            bar carries its own, and a second one here said the same thing
            for whichever member happened to be picked.
            A stored team's lock toggle stands in it instead,
            the same one the Teams page shows. */}
              <Box
                sx={{
                  width: CONTROLS.slots.optimizerForm,
                  height: CONTROLS.champPickerHeight,
                  flex: "0 0 auto",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  // A phone gives an empty slot to the name.
                  [`html[${TOUCH_ATTR}] &:empty`]: { display: "none" },
                }}
              >
                {isTeam && shownTeamId != null && shownTeam && (
                  <TeamLockButton
                    locked={shownTeamLocked}
                    onToggle={() => {
                      // Reads `session.data`, the live document `saveTeams`
                      // writes through, like every team write on this page.
                      const account = session.data;
                      const team = account?.teams.teams[shownTeamId];
                      if (!account || !team) return;
                      const locked = teamEditable(team);
                      saveTeams({
                        ...account.teams,
                        teams: { ...account.teams.teams, [shownTeamId]: { ...team, locked } },
                      });
                    }}
                  />
                )}
                {!isTeam && championId != null && hasAltForm(championId) && (
                  <FormButton
                    t={t}
                    form={settings.form}
                    size={CONTROLS.slots.optimizerForm}
                    height={CONTROLS.champPickerHeight}
                    joinedLeft
                    onToggle={() => toggleForm(championId)}
                  />
                )}
              </Box>
            </Stack>
            {pickerOpen && data && (
              <SubjectDialog
                data={data}
                heroOf={heroOf}
                teamId={shownTeamId}
                // MULTI-SELECT: ticking champions IS
                // building the team, so the Members card no longer has to exist.
                // Tick nobody and the page is about one champion; tick several
                // and they are the plan, in the order the table shows.
                // The plan's members, else the ONE champion on screen: with no
                // team the plan is empty, and a picker that opened with nobody
                // ticked offered "Pick a champion" over a page that was already
                // about somebody.
                members={subjectIds}
                // The UNNAMED team's own count, not the plan on screen's: it is
                // still there while a saved team is shown, so the Team tab keeps
                // offering the way back to it.
                scratchSize={
                  customPlan.members.length >= TEAM_MIN_MEMBERS ? customPlan.members.length : 0
                }
                scratchMembers={customPlan.members.map((m) => m.heroId)}
                poolOwner={championId}
                champOf={(id) => pickerById.get(id) ?? null}
                lastRunMs={(id) =>
                  (history ?? []).find((r) => r.meta.team?.teamId === id)?.finishedMs ?? null
                }
                onPickTeam={(id) => setSubject({ teamId: id })}
                onSaveAsTeam={() => setNamingTeam({ kind: "draft" })}
                onSaveSquad={(members, pick) => setNamingTeam({ kind: "squad", members, pick })}
                onSeedFromFight={(pick) => void seedFromFight(pick)}
                // THE PRESS NAMES WHAT IT MAKES. It used
                // to read "Use these (copies the team)" on a named team — a
                // mechanism in a parenthesis, on the one control that commits,
                // and it warned about a copy that does not happen for the case
                // people meet most: an UNNAMED team takes a membership edit
                // itself (`setMembers`), and only a NAMED one forks.
                //
                // So three presses for the three things this can do, and the
                // reason moves out of the label into the line beside it.
                // A click on a row is POINTING at a champion, and when the page
                // already carries her — she is in the team on screen — the point
                // is answered right there: the tabs move to her while the dialog
                // stays open. Ticking her off does not
                // stop that; the tick is about membership, and the Apply is what
                // commits it. Somebody NOT in the team is left alone: showing her
                // would mean either a subject the team never heard of, or a
                // membership nobody asked for yet.
                onActOnRow={(c) => {
                  if (!shownPlan.members.some((m) => m.heroId === c.id)) return;
                  setSubject({ championId: c.id });
                  // The team-setup tab lights no chip (it is about the team, not
                  // a member), so following a pick there would be invisible —
                  // the same kick the chips themselves do when clicked.
                  if (tab === "team") setPickedTab("stats");
                  lastActedRef.current = c.id;
                }}
                onApplyMembers={(ids) => {
                  // Who was NOT in the team before this apply — read before the
                  // write, since it is what the write is about.
                  // The ticks the dialog opened with: the one champion on screen
                  // counts as known too, or she would read as the first one
                  // ADDED and keep the screen from the champion who was.
                  const known = new Set(subjectIds);
                  const added = ids.filter((id) => !known.has(id));
                  // The last row the user touched, and only while it survives
                  // the apply: with nothing new added, that pointing is the
                  // clearest thing the press carries.
                  const acted = lastActedRef.current;
                  void (async () => {
                    // A declined discard leaves the dialog open with the ticks
                    // as they were — the question was "do you mean it", and no
                    // is an answer, not a reason to close.
                    if ((await setMembers(ids)) == null) return;
                    // The page follows the picking. Adding champions means the
                    // FIRST NEW ONE takes the screen:
                    // somebody just joined to be worked on, and leaving the tabs
                    // on whoever was there before made the pick look ignored.
                    // With nothing added, the rule is only that the subject must
                    // never be somebody the team never heard of.
                    //
                    // NOT through `setSubject`: every branch already picks out of
                    // `ids`, which IS the membership this apply just wrote, while
                    // the invariant would re-check against the stored team — and
                    // the save `setMembers` performs has not necessarily landed in
                    // `session.data` by this line. Picking from `ids` satisfies
                    // the invariant by construction, one step earlier.
                    if (added.length > 0) setChampionId(added[0]);
                    else if (acted != null && ids.includes(acted)) setChampionId(acted);
                    else if (ids.length > 0 && (championId == null || !ids.includes(championId)))
                      setChampionId(ids[0]);
                    setPickerOpen(false);
                  })();
                }}
                // Double-click COMMITS the champion, the way ticking her and
                // pressing the apply button would — one gesture instead of two
                // for the common case of wanting exactly one more champion.
                //
                // What committing MEANS follows what is on screen, because the
                // dialog is answering a different question in each case:
                //
                //  - a TEAM is up, so the roster is a membership list: she JOINS
                //    the ones already ticked and takes the screen, exactly as
                //    the apply button would with her tick added — the ticks come
                //    from the dialog, so "already ticked" means what it says even
                //    when the user has just changed them. A named team forks on
                //    the way through, and a declined discard leaves the dialog
                //    open — `setMembers` owns both, so the two routes to a
                //    membership edit cannot answer them differently.
                //  - a SINGLE champion (or nobody) is up, so the roster is a
                //    subject list: she REPLACES the pick and it stays single. No
                //    membership is built out from under a user who never asked
                //    for a team.
                onPickChampion={(c, checked) => {
                  if (!isTeam) {
                    // The team goes with her: picking ONE champion is picking a
                    // single-champion subject, so a team still standing in the
                    // header would be a team this champion need not be in.
                    // `isTeam` is false here, so there is no
                    // team worth keeping — but `teamId` may still name a stale
                    // one the account has since lost, and that is exactly the
                    // pair that used to disagree.
                    setSubject({ championId: c.id, teamId: null });
                    setPickerOpen(false);
                    return;
                  }
                  // THE TICKS AS THEY STAND, plus her — not the membership the
                  // page committed earlier. Reading the
                  // stored plan here meant a double click silently discarded
                  // every tick the user had just changed: untick the whole team,
                  // double-click somebody, and the team came back untouched with
                  // her added. The dialog hands over what its boxes say, which is
                  // what the Apply button sends, so the two agree by construction.
                  const ids = checked ?? shownPlan.members.map((m) => m.heroId);
                  const next = ids.includes(c.id) ? ids : [...ids, c.id];
                  void (async () => {
                    if ((await setMembers(next)) == null) return;
                    setChampionId(c.id);
                    setPickerOpen(false);
                  })();
                }}
                onClose={() => setPickerOpen(false)}
                onSaveTags={saveTags}
                // The pool exclusions live in THIS champion's settings, and this
                // is the one picker opened with them on screen — so the right
                // click can take a champion's gear out of the pool from the same
                // place the roster is being read. Only meaningful while other
                // champions' gear is in play at all.
                excludedFromPool={
                  shownSettings.pool.othersGear ? shownSettings.pool.excludedChampions : undefined
                }
                onSetExcludedFromPool={(ids) =>
                  changeSettings({
                    ...shownSettings,
                    pool: { ...shownSettings.pool, excludedChampions: ids },
                  })
                }
                // Through `changeSettingsOf`, which is the ONE door that knows
                // where a champion's setup lives: the shown team's copy of a
                // member, or her own document. Clearing a member here must not
                // reach into her own document, or into another team's copy of
                // her — the same rule every other write on this page follows.
                onClearSettings={(ids) => {
                  for (const id of ids) changeSettingsOf(id, freshSettings());
                }}
              />
            )}

            {/* Copy a panel between champions — ONE dialog for every panel and
            both directions, because it is the same question each time
            ("which champion?") and the same table that answers it
            everywhere else in the app.

            FROM picks exactly one (whose settings we take), so it runs in
            pick mode; TO ticks any number, so it runs in select mode — the
            same two modes the champion picker and the team's member picker
            already use. */}
            {copyPanel && data && championId != null && (
              <ChampTableDialog
                data={data}
                heroOf={heroOf}
                selectedId={copyPanel.dir === "from" ? null : championId}
                title={
                  copyPanel.dir === "from" ? t("optimizer.copyFromWhom") : t("optimizer.copyToWhom")
                }
                // WHAT moves: the cards, ticked where the dialog was opened from
                // and editable in the footer beside the verb.
                footerStart={
                  <CopyCardsMenu
                    cards={copyPanel.cards}
                    linked={linkedCards}
                    onChange={(cards) => setCopyPanel({ ...copyPanel, cards })}
                  />
                }
                // Narrowed to the team, ON by default:
                // copying a panel is nearly always about the champions already
                // on screen, and a 300-row roster buries the four the question
                // is about. One click widens it to the whole roster.
                // The queue beside it: copying one setup to
                // every champion waiting in the queue is the other usual aim.
                scopes={[
                  {
                    key: "team",
                    label: t("optimizer.thisTeamScope"),
                    ids: shownPlan.members.map((m) => m.heroId),
                  },
                  {
                    key: "queue",
                    label: t("optimizer.thisQueueScope"),
                    ids: [
                      ...new Set(
                        queueSession.queue.entries.flatMap((e) => entryChampions(e, data.teams)),
                      ),
                    ],
                  },
                ]}
                {...(copyPanel.dir === "to"
                  ? {
                      mode: "select" as const,
                      // Everyone the dialog offers, ticked:
                      // copying to the team is what the gesture is
                      // nearly always for, and the scope already narrows the
                      // rows to them. Untick to aim narrower. `copyPanelTo`
                      // skips the champion on screen, so carrying her here is
                      // harmless and keeps "all" meaning every row.
                      initialSelection: copyTargetIds,
                      // Copying to nobody does nothing, so the verb goes dead
                      // rather than closing the dialog on an empty press.
                      needsSelection: true,
                      applyLabel: t("optimizer.copyToThem"),
                      onApply: (ids: number[]) => {
                        copyPanelTo(copyPanel.cards, ids);
                        setCopyPanel(null);
                      },
                      onPick: () => {},
                    }
                  : {
                      // One click is enough to say "this one": there is nothing
                      // to read off the row first, unlike the subject picker.
                      pickOnClick: true,
                      onPick: (c: RosterChamp) => {
                        copyPanelFrom(copyPanel.cards, c.id);
                        setCopyPanel(null);
                      },
                    })}
                onClose={() => setCopyPanel(null)}
                onSaveTags={saveTags}
              />
            )}

            {/* The run history sits at the picker's right hand: it is a second way
            to pick a champion — with the settings and results of a run she
            already had. */}
            <HistoryButton
              rows={history ?? []}
              champOf={(id) => pickerById.get(id) ?? null}
              teamGone={(teamId) => data != null && data.teams.teams[teamId] == null}
              busy={running}
              onPick={(row) => void openHistoryRow(row)}
              onDelete={deleteHistory}
              onSetLocked={setHistoryLocked}
            />

            {/* THE SUBJECT'S OWN VERBS. The pickers are gone from the header —
            champion, team and past battle are three tabs of one dialog now
— and what is left here acts ON the
            subject that dialog named.

            ALWAYS MOUNTED, dead until the account has loaded:
            a block that arrives with the data reflowed every
            control right of it. The header's rule, in two halves — a control
            whose act is BLOCKED right now stays and is disabled with the
            reason in its hover; a control whose act has NO MEANING for the
            subject (detach an unnamed team, name a named one) leaves its
            slot reserved and empty. */}
            <>
              {/* NAME IT — the one thing that keeps an unnamed team.
                Its own reserved slot, for the same reason as
                the detach slot beside it: on a named team or a draft the
                slot is empty, never gone. */}
              {/* An empty slot is a hole in the
              row — the verb comes and goes with the unnamed team. */}
              <Box
                sx={{
                  width: CONTROLS.iconButtonSlot,
                  flexShrink: 0,
                  ...(!shownTeam?.unnamed && { display: "none" }),
                }}
              >
                {shownTeam?.unnamed && (
                  <IconLabel label={t("optimizer.nameTeam")} detail={t("optimizer.nameTeamTip")}>
                    <IconButton
                      onClick={() => setNamingTeam({ kind: "draft" })}
                      aria-label={t("optimizer.nameTeam")}
                    >
                      <DriveFileRenameOutlineRounded fontSize="small" />
                    </IconButton>
                  </IconLabel>
                )}
              </Box>
            </>
            {/* Saved configs sit beside Reset: both answer "where do these
            settings come from", and the dirty dot makes the loaded name
            honest as soon as a slider moves. */}
            <ConfigBar
              presets={presets}
              loadedId={loadedPresetId}
              dirty={dirty}
              // A locked team's member rests the load gestures for the same
              // reason a run does: loading would swap settings that `changeSettings`
              // then refuses, so the press would look live and do nothing. Saving
              // and exporting a config only READ, so they stay offered.
              busy={running || settingsLocked}
              hasRun={showBuilds.length > 0 && !running}
              onSave={saveConfig}
              onLoad={loadConfig}
              onRename={renameConfig}
              onDelete={deleteConfigs}
              onHide={hideConfig}
              onMove={moveConfig}
              onExport={exportConfigs}
              onImport={(f) => void importConfigs(f)}
              // The header's resets live in this menu:
              // each tab bar resets its own tab, and these take everything.
              // Dead for a locked team's member — `changeSettings` refuses the
              // write either way; WHY is the banner over the tabs.
              resets={[
                {
                  key: "all",
                  label: t("optimizer.resetAllRow"),
                  detail: t("optimizer.resetAllTip"),
                  icon: <MenuIcon of="resetTabs" />,
                  disabled: settingsLocked,
                  run: () => void resetAll(),
                },
                ...(isTeam
                  ? [
                      {
                        key: "team",
                        label: t("optimizer.resetTeamRow"),
                        detail: t("optimizer.resetTeamTip", { team: t("optimizer.tabTeam") }),
                        icon: <MenuIcon of="resetTeam" />,
                        disabled: shownTeamLocked,
                        run: () => void resetTeam(),
                      },
                    ]
                  : []),
              ]}
            />

            {/* THE Copy (the tab bars' own went). It
            opens with the cards of the tab on screen ticked — every card
            from a tab that holds none — and its card list re-ticks the
            rest. Dead for a locked team's member, like Reset. */}
            <CopyMenu
              disabled={settingsLocked || championId == null}
              targets={copyTargetCount}
              onCopyFrom={() => openCopy(copyCards, "from")}
              onCopyTo={() => openCopy(copyCards, "to")}
            />

            {/* Config confirmations are an OVERLAY under
            the row's right edge: out of the row's flow, so a long one never
            squeezes a control or clips at the window edge, and it wraps on
            its own plate rather than being cut. It fades on its own. */}
            <Typography
              variant="hint"
              role="status"
              sx={{
                ...CONFIG_NOTE_PLATE,
                position: "absolute",
                top: "100%",
                right: 0,
                zIndex: (theme) => theme.zIndex.tooltip - 1,
                maxWidth: CONTROLS.slots.configNote,
                color: "success.main",
                opacity: configNote ? 1 : 0,
                pointerEvents: "none",
                transition: NOTE_FADE_CSS,
                [REDUCED_MOTION]: { transition: "none" },
              }}
            >
              {nameMarks(configNote ?? "", { fontWeight: 600 })}
            </Typography>
          </Stack>

          {/* THE TEAM BAR: the team's champions as chips in
          running order — always visible, so hopping between members never
          means re-finding them. Which team is on screen is picked in the
          HEADER above, and WHO is in it in the champion dialog beside it.
          
          The chips DRAG: left to right is the running
          order, first in line picks gear first. That is the whole of what
          the Team setup tab's members list used to say, in the strip that
          was already on screen showing the same champions.

          TWO MEMBERS OR MORE. A bar of one chip says
          nothing the header does not already say — that champion's name is
          right above it — and everything the bar is FOR (hopping between
          members, dragging the running order) needs somebody to hop to. It
          was gated on "any members at all", so a single champion drew a
          one-chip bar.

          The COUNT, not `isTeam`: a stored team counts as a team however few
          members it has left, and one of those must not draw a lone chip
          either. Its Team setup tab is still there — that is where a team
          this thin gets filled. */}
          {data && shownPlan.members.length >= TEAM_MIN_MEMBERS && (
            // ONE line, always: a wrapping bar cost the
            // content below it a row per overflow, so the chips scroll sideways
            // instead. `flexShrink: 0` on the children keeps them at their own
            // width — without it flex squeezes ten members into the line and
            // nothing ever overflows (or scrolls).
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
              {/* A locked team's chips pick up nothing: they say so (`LockZone`). */}
              <LockZone locked={shownTeamLocked}>
                <DndContext
                  // A LOCKED team's order is not re-sorted: nothing to pick up.
                  sensors={lockedSensors(memberSensors, shownTeamLocked)}
                  collisionDetection={SORTABLE_COLLISION}
                  autoScroll={STRIP_BIN_AUTOSCROLL}
                  onDragEnd={onMemberDragEnd}
                >
                  <DropBin label={t("optimizer.takeOutOfTeam")} takes={() => true} />
                  {/* The chip slides only along the strip; its ghost travels to the
                bar (the strip's own scroller never grows). */}
                  <DragGhost
                    label={(id) =>
                      champDisplayShortName(
                        data.champions.find((c) => c.id === Number(id)),
                        heroOf,
                        t,
                      )
                    }
                  />
                  <SortableContext
                    items={fieldMembers.map((m) => m.heroId)}
                    strategy={horizontalListSortingStrategy}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{
                        alignItems: "center",
                        flexWrap: "nowrap",
                        overflowX: "auto",
                        overflowY: "hidden",
                        flex: 1,
                        minWidth: 0,
                        ...LEAD_HANG_ROOM,
                        pb: CONTROLS.pad.dense + LEAD_HANG,
                        "& > *": { flexShrink: 0 },
                      }}
                    >
                      {fieldMembers.map((m, i) => {
                        const row = pickerById.get(m.heroId);
                        const gone = row ? null : absentFace(m.heroId);
                        const chip = (
                          <MemberChip
                            heroId={m.heroId}
                            row={row ?? null}
                            gone={gone}
                            name={
                              row
                                ? rosterShortName(row)
                                : gone?.name
                                  ? gone.name
                                  : champDisplayName(
                                      data.champions.find((c) => c.id === m.heroId),
                                      heroOf,
                                      t,
                                    )
                            }
                            source={row ? memberSource(shownTeam, row) : null}
                            leads={i === leadAt}
                            selected={tab !== "team" && m.heroId === championId}
                            onMenu={(at) => setMemberMenu({ heroId: m.heroId, at })}
                            onPick={() => {
                              setSubject({ championId: m.heroId });
                              if (tab === "team") setPickedTab("stats");
                            }}
                            // Double-click opens her Results,
                            // the same as on her row in the run queue.
                            onResults={() => setPickedTab("results")}
                          />
                        );
                        // A member with a second form carries the form button JOINED to
                        // her chip — which form each member is
                        // scored in is part of the team's plan, so it must be legible
                        // and switchable without visiting her tabs first. No reserved
                        // slot here, unlike the subject bar: these chips already
                        // scroll in their own lane, and holding a gap after every
                        // non-Mythical would just spread the team out.
                        return (
                          <SortableMember key={m.heroId} id={m.heroId}>
                            {gone ? (
                              // NOT ON THIS ACCOUNT: her chip opens her settings
                              // like any other, and the mark beside it asks who
                              // takes her place. One row,
                              // centred, so the mark sits level with the chip.
                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: CONTROLS.gap.wrap,
                                }}
                              >
                                {chip}
                                <IconLabel
                                  label={t("teams.memberAbsent")}
                                  detail={
                                    shownTeamLocked
                                      ? t("teams.lockedBlocked")
                                      : t("teams.replaceTip")
                                  }
                                >
                                  <span>
                                    <ButtonBase
                                      aria-label={t("optimizer.replaceNamed", {
                                        name: gone.name ?? "",
                                      })}
                                      disabled={shownTeamLocked}
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={() => setReplacing(m.heroId)}
                                      sx={{ ...ROUNDED, color: "error.main", display: "flex" }}
                                    >
                                      <ErrorOutlineRounded fontSize="small" />
                                    </ButtonBase>
                                  </span>
                                </IconLabel>
                              </Box>
                            ) : hasAltForm(m.heroId) ? (
                              <>
                                <Box
                                  sx={{
                                    display: "flex",
                                    "& > button": {
                                      borderTopRightRadius: 0,
                                      borderBottomRightRadius: 0,
                                    },
                                  }}
                                >
                                  {chip}
                                </Box>
                                {/* `stretch` lets it take the chip's own height — the
                          chips size to their content, so a fixed number here
                          would leave a step in the joined edge. */}
                                <FormButton
                                  t={t}
                                  form={settingsOfChamp(m.heroId).form}
                                  size={CONTROLS.queueRail.formButton}
                                  stretch
                                  joinedLeft
                                  onToggle={() => toggleForm(m.heroId)}
                                />
                              </>
                            ) : (
                              chip
                            )}
                          </SortableMember>
                        );
                      })}
                    </Stack>
                  </SortableContext>
                </DndContext>
              </LockZone>
              {/* No trailing hints. The bar said "ad-hoc
              team — optimizing keeps it for good" and named any champion who
              was not a member; the team picker already carries the first as
              its own label and secondary, and a visitor is legible from the
              chips themselves — none of them lit. Both were text where the
              controls already speak. */}
            </Stack>
          )}
        </Stack>
      </HeadBand>

      {/* A member chip's right-click menu: the gestures that ARE reachable by
          dragging and by the picker, made visible — plus the one that is
          not, which config this member runs with. Anchored at the pointer,
          the same way the champion table's own row menu is. */}
      {memberMenu != null &&
        (() => {
          const at = shownPlan.members.findIndex((m) => m.heroId === memberMenu.heroId);
          const member = at < 0 ? null : shownPlan.members[at];
          if (!member || !data) return null;
          const patch = shownTeamId == null ? patchCustomPlan : patchTeamPlan;
          // By place in the TOP ROW (`fieldMembers`), the order the chips show.
          const place = fieldMembers.findIndex((m) => m.heroId === memberMenu.heroId);
          const move = (by: -1 | 1) => {
            const next = fieldMembers[place + by];
            if (next) moveInField(memberMenu.heroId, next.heroId);
            setMemberMenu(null);
          };
          // This member's configs first — a config names the champion it was
          // built for, so hers are the ones worth offering at the top.
          const configs = [...data.presets].sort((a, b) => {
            const am = a.championId === member.heroId ? 0 : 1;
            const bm = b.championId === member.heroId ? 0 : 1;
            return am - bm || a.name.localeCompare(b.name);
          });
          return (
            <RowMenu
              at={memberMenu.at}
              onClose={() => setMemberMenu(null)}
              heading={t("teams.memberMenu")}
              name={teamMemberName(
                shownTeam,
                member.heroId,
                data.champions.find((c) => c.id === member.heroId),
                heroOf,
                t,
              )}
              change={[
                // What this member RUNS WITH — the one thing a chip cannot
                // show, so it lives here rather than in a card of its own.
                <ValueMenuRow
                  key="own"
                  selected={member.presetId == null}
                  onClick={() => {
                    patch((p) => {
                      const t = p.members.find((m) => m.heroId === memberMenu.heroId);
                      if (t) t.presetId = null;
                    });
                    setMemberMenu(null);
                  }}
                  label={t("optimizer.thisTeamsSettings")}
                  detail={t("optimizer.thisTeamsSettingsDetail")}
                />,
                ...configs.map((c) => (
                  <ValueMenuRow
                    key={c.id}
                    selected={member.presetId === c.id}
                    onClick={() => {
                      patch((p) => {
                        const t = p.members.find((m) => m.heroId === memberMenu.heroId);
                        if (t) t.presetId = c.id;
                      });
                      setMemberMenu(null);
                    }}
                    label={c.name}
                    detail={
                      c.championName && c.championId !== member.heroId
                        ? nameMarks(
                            t("optimizer.savedForChampion", { name: markName(c.championName) }),
                          )
                        : t("optimizer.herOwnSavedConfig")
                    }
                  />
                )),
                <Divider key="replace-rule" />,
                <MenuRow
                  key="replace"
                  disabled={shownTeamLocked}
                  onClick={() => {
                    setReplacing(memberMenu.heroId);
                    setMemberMenu(null);
                  }}
                  icon={<MenuIcon of="replace" />}
                  label={t("teams.replace")}
                  detail={shownTeamLocked ? t("teams.lockedBlocked") : t("teams.replaceTip")}
                />,
                <MenuRow
                  key="takeOut"
                  onClick={() => {
                    setMemberMenu(null);
                    // Taking one champion out of the team goes through the ONE
                    // membership door, so dropping to a single champion asks
                    // the same question it does everywhere else.
                    void setMembers(
                      shownPlan.members
                        .filter((m) => m.heroId !== memberMenu.heroId)
                        .map((m) => m.heroId),
                    );
                  }}
                  icon={<MenuIcon of="removeFromTeam" />}
                  label={t("optimizer.takeOutOfTeam")}
                  detail={
                    // The draft collapses to a single champion below two, and
                    // so does the draft a NAMED team forks into; an unnamed
                    // team stays a team (and the subject) with one.
                    !shownTeam?.unnamed && shownPlan.members.length === TEAM_MIN_MEMBERS
                      ? t("optimizer.takeOutLastTwo")
                      : t("optimizer.takeOutKeepsSettings")
                  }
                />,
                // Her own menu, one step in.
                <ChampSubmenuRow
                  key="champ"
                  heroId={memberMenu.heroId}
                  onClose={() => setMemberMenu(null)}
                />,
              ]}
              arrange={[
                <MenuRow
                  key="left"
                  disabled={place === 0}
                  onClick={() => move(-1)}
                  icon={<MenuIcon of="moveLeft" />}
                  label={t("optimizer.moveLeft")}
                  detail={
                    place === 0 ? t("optimizer.alreadyFirst") : t("optimizer.picksGearEarlier")
                  }
                />,
                <MenuRow
                  key="right"
                  disabled={place === fieldMembers.length - 1}
                  onClick={() => move(1)}
                  icon={<MenuIcon of="moveRight" />}
                  label={t("optimizer.moveRight")}
                  detail={
                    place === fieldMembers.length - 1
                      ? t("optimizer.alreadyLast")
                      : t("optimizer.picksGearLater")
                  }
                />,
              ]}
            />
          );
        })()}

      {replacing != null && data && (
        <ReplaceMemberDialog
          data={data}
          heroOf={heroOf}
          name={teamMemberName(
            shownTeam,
            replacing,
            data.champions.find((c) => c.id === replacing),
            heroOf,
            t,
          )}
          onSaveTags={saveTags}
          onReplace={(to) => {
            replaceMember(replacing, to);
            setReplacing(null);
          }}
          onClose={() => setReplacing(null)}
        />
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* The no-capture warning lives with the header (where the champion
          and form are picked) since the Champion tab dissolved — the Stats
          tab's sheet columns read "—" without it. */}
      {champ && !hasCapture && (
        <Alert severity="warning">
          {settings.form === 2 ? t("optimizer.noAltCaptureAlert") : t("optimizer.noCaptureAlert")}
        </Alert>
      )}

      {!data ? (
        <Alert
          severity="info"
          action={
            <Button disabled={!online || syncing} onClick={() => void sync()}>
              {t("optimizer.syncFromGame")}
            </Button>
          }
        >
          {/* One WHOLE sentence per case rather than a head with an
                appended parenthetical, which no other language can reorder. */}
          {online ? t("optimizer.syncPrompt") : t("optimizer.syncPromptOffline")}
        </Alert>
      ) : (
        <RailBox
          bar={
            <>
              <KeepPress
                t={t}
                keep={{
                  kept: subjectKept != null,
                  blocked: keepBlocked || keepRefused,
                  hint: keepHint,
                  onClick: () => void keepSubject(),
                }}
                blockers={runBlockers}
              />
              <Typography variant="label" sx={{ color: "text.secondary" }}>
                {t("optimizer.combinationsLabel")}{" "}
                <Box component="span" sx={{ color: "text.primary" }}>
                  {combinationsText(preview?.combinations)}
                </Box>
              </Typography>
            </>
          }
        >
          {/* tabs + content */}
          <Stack sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {/* The strip stays ONE dense line and scrolls by arrows when it
                runs out of room — it never wraps, because a second row would
                cost the content below it. */}
            {/* Team setup leads the strip: the setup —
                which team, shared scenario, reservations, after-each — is a
                tab like any other, and the only way in (the team bar's
                duplicate button is gone).

                It is DEAD below two champions:
                one champion is not a team, and every card on the
                tab is about what several of them share. Dead rather than gone:
                it leads the strip, so its coming and going moved every other
                tab. Picking a second in the header's champion dialog brings
                it back. `tab` above still corrects a stale pick of it. */}
            {/* Slots carries everything the search MAY USE — the slots, the
                gear pool, and the two theorycraft cards; Candidates is what
                the run DID with them (titles follow content).

                FOUR cards, and a tab strip is one row: the title names two of
                them rather than listing all four.
                "Slots & Glyphs" over "Slots & Pool" because the Gear pool is
                the card a reader finds by scrolling, and the glyph floors are
                the one they would otherwise go looking for another tab to
                hold. */}
            {noSubject ? (
              <Alert severity="info">{t("optimizer.noSubject")}</Alert>
            ) : (
              <>
                <ViewTabs
                  value={tab}
                  onChange={setPickedTab}
                  ariaLabel={t("optimizer.tabsAria")}
                  // ONE camera, at the right end of the tabs it pictures:
                  // the open tab, whole, with whose and which on top.
                  // For a team it copies one picture per member in team order,
                  // the one on screen last.
                  trailing={
                    <Stack
                      direction="row"
                      sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, flexWrap: "wrap" }}
                    >
                      {/* These set the tabs below, so a LOCKED team's member
                          has them dead too, the same way (`settingsLocked`). */}
                      <LockZone locked={settingsLocked}>
                        <Box
                          component="fieldset"
                          disabled={settingsLocked}
                          sx={{ display: "contents" }}
                        >
                          {/* The open tab's preset and Reset stand on
                              its strip, not on a row of their own. */}
                          {(tab === "stats" ||
                            tab === "sets" ||
                            tab === "scenario" ||
                            tab === "slots") &&
                            panelBarFor(tab, shape.phone)}
                          {/* Red like Reset, and only while there is theorycraft to
                              clear: one press puts every setting that makes it
                              one back to the factory. */}
                          {(theorycraftActive(settings) || Object.values(craft).some(Boolean)) && (
                            <PanelReset
                              label={t("config.theorycraftTag")}
                              name={t("optimizer.tcName")}
                              nameMid={t("optimizer.tcNameMid")}
                              tip={theorycraftTip(t, settings, craft)}
                              compact={shape.phone}
                              onReset={() =>
                                changeSettings(
                                  rewriteSettings(withoutTheorycraft(settings, craft.maxBooked)),
                                )
                              }
                            />
                          )}
                        </Box>
                      </LockZone>
                      <ShotButton
                        label={isTeam ? t("optimizer.shotTeam") : t("optimizer.shot")}
                        pictures={async () => {
                          const tabName = (id: number | null) =>
                            shotCaption(
                              t,
                              [
                                shownTeam?.name,
                                champDisplayName(
                                  data?.champions.find((c) => c.id === id),
                                  heroOf,
                                  t,
                                ),
                              ]
                                .filter(Boolean)
                                .join(" · "),
                              t(OPTIMIZER_TAB_LABEL[tab]),
                            );
                          const shotNow = async (id: number | null) => {
                            // The tab shows `id` once its box says so (the subject
                            // switch commits a render later).
                            for (let i = 0; i < 90; i++) {
                              const box = tabBoxRef.current;
                              if (box && box.dataset.hero === String(id ?? ""))
                                return await nodeShotBytes(
                                  box,
                                  CONTROLS.shotW.optimizerTab,
                                  tabName(id),
                                );
                              await nextFrame();
                            }
                            return null;
                          };
                          const here = championId;
                          if (!isTeam || tab === "team")
                            return [await shotNow(here)].filter((b) => b != null);
                          const order = shownPlan.members
                            .map((m) => m.heroId)
                            .filter((id) => id !== here);
                          const out: (Uint8Array | null)[] = [];
                          for (const id of order) {
                            setSubject({ championId: id });
                            out.push(await shotNow(id));
                          }
                          setSubject({ championId: here });
                          out.push(await shotNow(here));
                          return out.filter((b): b is Uint8Array => b != null);
                        }}
                        stem={() =>
                          [
                            shownTeam?.name ?? champDisplayName(champ ?? undefined, heroOf, t),
                            t(OPTIMIZER_TAB_LABEL[tab]),
                          ]
                            .filter(Boolean)
                            .join(" ")
                        }
                      />
                    </Stack>
                  }
                  tabs={[
                    {
                      value: "team",
                      label: t("optimizer.tabTeam"),
                      dead: isTeam ? undefined : t("optimizer.tabTeamDead"),
                    },
                    { value: "stats", label: t("optimizer.tabStats") },
                    {
                      value: "scenario",
                      label: (
                        <CraftTabLabel
                          text={t("optimizer.tabScenario")}
                          crafted={Object.values(craft).some(Boolean)}
                        />
                      ),
                    },
                    { value: "sets", label: t("optimizer.tabSets") },
                    { value: "slots", label: t("optimizer.tabSlots") },
                    {
                      value: "pool",
                      label: (
                        <CraftTabLabel
                          text={t("optimizer.tabCandidates")}
                          crafted={theorycraftActive(settings)}
                        />
                      ),
                    },
                    {
                      value: "results",
                      label:
                        showBuilds.length > 0
                          ? t("optimizer.tabResultsCount", { n: showBuilds.length })
                          : t("optimizer.tabResults"),
                    },
                  ]}
                />
                {/* key={tab}: a fresh box per tab — a horizontal scroll picked
                up on one tab (wide Stats sheet) must not carry into the
                next (Scenario opened clipped). */}
                {/* Candidates and Results are full-height tabs: they take the
                leftover space and their own panes scroll inside. A tab of columns
                (Team, Scenario, Slots & Glyphs) hands them this box's height and each
                column scrolls on its own (`COLUMNS_HOST`); the rest, and one lane,
                stay content-sized and let THIS box do the scrolling. */}
                {/* `scrollbarGutter: stable` keeps ONE content width whether or
                not a tab scrolls — without it the box jumps 10px narrower on
                the tall tabs. */}
                <Box
                  key={tab}
                  ref={setTabBox}
                  // Whose tab this is, for the camera's series (above).
                  data-hero={championId ?? ""}
                  onScroll={keepTabScroll}
                  sx={{
                    // A margin, not the box's padding: a card head pinned in
                    // this box pins at its top edge, and rows scrolled up
                    // showed through a padding above it.
                    "& > :first-child": { mt: CONTROLS.pad.roomy },
                    scrollbarGutter: "stable",
                    minWidth: 0,
                    // Its panes end one gap above the edge (the page's gaps).
                    ...(tab === "pool" || tab === "results"
                      ? { ...FLEX_FILL, overflow: "hidden", "--rm-end": "0px" }
                      : { ...SCROLL_COLUMN, overflow: "auto", ...COLUMNS_HOST }),
                    // On a phone it grows: the page scrolls.
                    [`html[${TOUCH_ATTR}] &`]: PHONE_GROWN,
                  }}
                >
                  {/* TEAM SETUP as a tab: one plan (a stored team's, or the
                  Custom scratch) — keyed by the subject so the scenario
                  holder re-seeds when it changes. */}
                  {tab === "team" && (
                    <TeamMode
                      key={`${shownTeamId ?? "custom"}:${aimEpoch}`}
                      data={data}
                      heroOf={heroOf}
                      config={config}
                      plan={shownPlan}
                      patchPlan={customMode ? patchCustomPlan : patchTeamPlan}
                      lockedWhy={shownTeamLocked ? t("teams.lockedBlocked") : undefined}
                      place={shownPlace}
                      setPlace={setShownPlace}
                      teamLeader={shownTeamLeader}
                      onSaveTags={saveTags}
                    />
                  )}
                  {/* Said ONCE, above the tabs' content, so the reason every
                  control below is dead is on screen — rather than only in the
                  hover of whichever one the user happens to try. The same
                  sentence the Teams page uses. The Team tab is locked by the
                  team alone (no member needed), and it printed its own copy
                  once — this is the only one now. */}
                  {(settingsLocked || (tab === "team" && shownTeamLocked)) && (
                    <Stack
                      direction="row"
                      sx={{
                        alignItems: "center",
                        gap: CONTROLS.gap.wrap,
                        color: "text.secondary",
                        pb: CONTROLS.pad.tight,
                      }}
                    >
                      <LockRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                      <Typography variant="hint">{t("teams.lockedBlocked")}</Typography>
                    </Stack>
                  )}
                  {/* A LOCKED team's member is not tuned here either: nothing of
                  a locked team is editable until the lock comes off.
                  ONE disabled fieldset over the five
                  settings tabs — the same mechanism the shared cards use —
                  so every control inside goes dead without five components
                  growing a prop. `team` has its own `lockedWhy`, and Pool
                  and Results are not settings edits, so they stay live. */}
                  <LockZone locked={settingsLocked}>
                    <Box
                      component="fieldset"
                      disabled={settingsLocked}
                      sx={{ border: 0, p: 0, m: 0, minWidth: 0 }}
                    >
                      {tab === "stats" && (
                        <StatsTab
                          settings={shownSettings}
                          onChange={changeSettings}

                          champ={champ}
                          heroOf={heroOf}
                          ceilings={ceilings}
                          ceilingsPending={ceilingsPending}
                          profiles={shownProfiles}
                          areaBonusLevels={data?.areaBonusLevels ?? {}}
                          currentAnom={anomCurrent ?? []}
                          // The Enemy column's header LEADS to the Enemy card — the
                          // one door onto the fight — rather than editing it. A
                          // linked enemy is the team's: its card is on the Team tab.
                          onOpenEnemy={() => setPickedTab(teamLinks.enemy ? "team" : "scenario")}
                          enemyLinked={teamLinks.enemy}
                          relations={relationView}
                        />
                      )}
                      {tab === "sets" && (
                        <SetsTab
                          // The merged view like every other tab: a document
                          // built from her own copy carried stale shared halves.
                          settings={shownSettings}
                          onChange={changeSettings}

                          wornSets={champ ? wornSets : undefined}
                          metTypeId={champ?.typeId}
                          metName={champ ? (heroOf(champ.typeId)?.name ?? "") : undefined}
                        />
                      )}
                      {tab === "scenario" && (
                        <ScenarioTab
                          settings={shownSettings}
                          onChange={changeSettings}

                          champ={champ}
                          profiles={shownProfiles}
                          effectRows={effectRows}
                          areaBonusLevels={data?.areaBonusLevels ?? {}}
                          heroOf={heroOf}
                          auraLink={scenarioLinkFor("aura", t("optimizer.auraAndArea"))}
                          enemyLink={scenarioLinkFor("enemy", t("optimizer.enemy"))}
                          // A linked card is the TEAM's, so it is read-only here —
                          // its unlink button is the way in. `teamLinks` is already
                          // false for a champion in no team, so a lone champion's
                          // cards stay live without a second test.
                          auraLinked={teamLinks.aura}
                          enemyLinked={teamLinks.enemy}
                          // The roster the Aura row's leader fill picks from. Only
                          // once the account has loaded — the picker IS the roster
                          // table, which has nothing to show without it.
                          leaderPick={data ? { data, heroOf, onSaveTags: saveTags } : undefined}
                          teamLeader={shownTeamLeader}
                        />
                      )}
                      {tab === "slots" && (
                        <SlotsTab
                          // The merged view, like Stats and Scenario: the Gear pool
                          // card is the team's while linked.
                          settings={shownSettings}
                          onChange={changeSettings}

                          // The rank and ascension the run scores her at, so the
                          // board opens what Level and ascension fills.
                          championAscension={
                            champ ? scoredProgress(champ, shownSettings, topAscension).ascension : 0
                          }
                          championRank={
                            champ ? scoredProgress(champ, shownSettings, topAscension).grade : 0
                          }
                          data={data}
                          championId={championId}
                          heroOf={heroOf}
                          onSaveTags={saveTags}
                          poolLink={scenarioLinkFor("pool", t("optimizer.gearPool"))}
                          poolLinked={teamLinks.pool}
                        />
                      )}
                    </Box>
                  </LockZone>
                  {tab === "pool" && (
                    <PoolTab
                      settings={shownSettings}
                      data={data}
                      preview={preview}
                      heroOf={heroOf}
                      onSaveTags={saveTags}
                    />
                  )}
                  {tab === "results" && (
                    <ResultsTab
                      data={data}
                      champ={champ}
                      currentAnom={anomCurrent ?? []}
                      builds={tableBuilds}
                      scoredWith={scoredWith}
                      sheetForm={viewForm}
                      currentDamage={tableCurrentDamage}
                      damagePending={damagePending}
                      originCol={queueAlternatives}
                      currentScore={viewCurrentScore}
                      saved={tableSaved}
                      savedBefore={tableSavedBefore}
                      onDropSavedBefore={
                        shownTeamId != null && championId != null
                          ? () => dropSavedBefore(shownTeamId, championId)
                          : undefined
                      }
                      currentSetAxes={outcomeIsMine ? session.currentSetAxes : null}
                      complete={viewOutcome?.complete ?? true}
                      covered={viewOutcome?.covered ?? Number.NaN}
                      stoppedConverged={outcomeIsMine ? (session.stoppedConverged ?? false) : false}
                      live={running}
                      ranAt={running ? null : viewOutcomeMeta}
                      gearChangedMs={data.gearChangedMs}
                      inputsMoved={inputsMoved}
                      settingsChanged={settingsMovedOn}
                      heroOf={heroOf}
                      onSaveTags={saveTags}
                      protectGear={protectGear}
                      addToTeam={addToTeam}
                      saveToTeam={saveToTeam}
                    />
                  )}
                </Box>
              </>
            )}
            {/* ONE naming dialog for two subjects: "Save as team…" names the
                scratch and keeps it; on an UNNAMED stored team it names that
                team, which is what stops it expiring. */}
            {/* `NameDialog` (components.tsx), not a second copy of it: this
                was the same field, the same Enter-submits and the same two
                buttons, hand-written. */}
            {namingTeam != null && (
              <TeamNameDialog
                label={t("optimizer.teamNameLabel")}
                initial=""
                taken={Object.values(data?.teams.teams ?? {}).map((x) => x.name)}
                groups={data?.teams.groups ?? []}
                action={
                  namingTeam.kind === "draft" && shownTeam?.unnamed
                    ? t("optimizer.nameTeamAction")
                    : t("optimizer.saveTeam")
                }
                onSubmit={(name, group) => {
                  if (namingTeam.kind === "squad") void saveSquadAsTeam(name, namingTeam, group);
                  else nameTeam(name, group);
                  setNamingTeam(null);
                }}
                onClose={() => setNamingTeam(null)}
              />
            )}
          </Stack>

          {/* run rail — the same Card language as the tabs (one style everywhere).

              THE RAIL IS ITS OWN SCROLLER. This page
              is sized to fill the window exactly, and the app shell around it
              scrolls whatever overflows — so anything that outgrows the
              window scrolls the WHOLE SCREEN, tab strip and subject bar and
              all. The rail can now
              outgrow it easily: expanding two teams in the queue is enough,
              and the result was a page-level scrollbar on a screen otherwise
              built to fit exactly.

              So the column stretches to the row (never `flex-start`, which
              sizes to content and is what let it push past the bottom), and
              the overflow lives INSIDE it. The cards keep their own heights
              and stack from the top; when they exceed the window the rail
              scrolls and everything else stays put. */}
          <Stack
            spacing={1.5}
            sx={{
              width: CONTROLS.runRail,
              flexShrink: 0,
              ...SCROLL_COLUMN,
              ...FILL_COLUMN_END,
              // The scrollbar rides the column edge; without this the cards'
              // own frames sit under it.
              pr: CONTROLS.pad.tight,
            }}
          >
            {/* The two rail cards carry the same (i) affordance:
                Run explains what the search costs, the reserve what
                it promises. One card having a tip and the neighbour
                below it none read as an oversight rather than a choice. */}
            <OptimizerRunCard
              t={t}
              constraints={constraints}
              preview={preview}
              keep={{
                kept: subjectKept != null,
                blocked: keepBlocked || keepRefused,
                hint: keepHint,
                onClick: () => void keepSubject(),
              }}
              into={intoOption}
              blockers={runBlockers}
            />
            <QueueCard
              draft={draftEntry}
              draftTeam={draftTeam}
              selectedId={subjectKept?.id ?? null}
              data={data}
              heroOf={heroOf}
              onSaveTags={saveTags}
              onShowResults={(heroId, teamId, results) => {
                // The row's own team comes with the champion
                // — not cosmetic: while a team is shown, the
                // live settings document is the TEAM's copy of the member,
                // so opening her under no team would show a different setup
                // than the one her queued run was searched under.
                //
                // Both halves in ONE write, so the order they are applied in
                // stops being this call site's problem: a member of the row's
                // team is kept, and a free single clears the team rather than
                // hunting for one she may separately belong to.
                setSubject({ championId: heroId, teamId: teamId ?? null });
                // A CLICK switches the champion and nothing else:
                // the tab stays, and the scroll box is keyed by
                // the tab, so it keeps its place too — the browser only
                // pulls it up where the new content is shorter. The one
                // exception is the Team setup tab, which shows no champion
                // at all: leaving it for Stats is what the member chips do.
                // A DOUBLE-click is the ask for her Results.
                if (results) setPickedTab("results");
                else if (pickedTab === "team") setPickedTab("stats");
              }}
              onEditTeam={(id) => {
                setSubject({ teamId: id });
                setPickedTab("team");
              }}
              onStopOrphan={stopOrphan}
              onMoveMember={(teamId, heroId, toHeroId) =>
                patchTeamPlan((p) => moveMemberTo(p, heroId, toHeroId), teamId)
              }
              ctx={queueCtx}
            />
            {/* No "Notes" card. Both of its lines were
                said better elsewhere, and a card whose whole content is a
                duplicate is rail space spent twice:

                  • the run blockers are already the DISABLED run buttons'
                    own hover ("Before this can run: …") — which is where you
                    look when a button will not press;
                  • the C.RATE cap warning is the Stats tab's saturated-axis
                    hover, on the very row that caused it, where it also greys
                    the slider. */}
          </Stack>
        </RailBox>
      )}
    </Stack>
  );
}

/** A combination count as the run card words it: past a billion, as a power. */
function combinationsText(n: number | undefined): string {
  if (n == null) return "…";
  return n >= 1e9 ? n.toExponential(1) : grouped(n);
}

/** The page's row: the tabs column and the run rail. When
 *  narrow, the rail becomes a bar and a drawer. */
function RailBox({ bar, children }: { bar: ReactNode; children: [ReactNode, ReactNode] }) {
  return (
    <RailOrBar bare main={children[0]} rail={children[1]} bar={bar} railWidth={CONTROLS.runRail} />
  );
}

/** THE RUN CARD — what the subject on screen costs, and the one press: Keep
 *  in queue. Its own component so the page's manual draws the very same card
 *  (`manualShots/optimizer.tsx`). Running is the queue's ▶, never this card's. */
export function OptimizerRunCard(props: {
  /** The page's own translate function — see `KeepPress`. */
  t: TranslateFn;
  constraints: number;
  preview: PoolPreview | null;
  keep: KeepOption;
  /** Where Keep in queue puts the subject. */
  into: IntoOption;
  blockers: string[];
}) {
  const t = props.t;
  return (
    <Card title={t("optimizer.runCardTitle")} tip={t("optimizer.runCardTip")}>
      {/* LEAN FOR GOOD: what the subject costs, and
          its one press — the same height in every state. The live search is
          the QUEUE's, so its readout and its controls live in the queue card. */}
      <Stack spacing={0.75}>
        <CostRows t={t} constraints={props.constraints} preview={props.preview} />
        <IntoRow t={t} into={props.into} />
        <KeepPress t={t} keep={props.keep} blockers={props.blockers} topGap />
      </Stack>
    </Card>
  );
}

/** The pick "New group" in `IntoOption.onPick`: an empty gear group the
 *  subject then goes into. */
export const NEW_GROUP = "new";

/** One champion of a group, as a small face in the Into list. */
type IntoFace = { champ: RosterChamp; source: FaceSource };

/** WHERE KEEPING GOES: the group the subject will join, and every group it
 *  could join. */
export type IntoOption = {
  value: GroupId;
  /** The short name the closed row shows: Solo, Gear group, Group 2. */
  label: string;
  /** Solo, then each gear group, with its entries counted and its champions
   *  in run order. */
  groups: { id: GroupId; label: string; solo: boolean; faces: IntoFace[] }[];
  /** A group, or `NEW_GROUP` for a new one. */
  onPick: (group: GroupId) => void;
};

/** The Into list's face count and its narrow tracks (a check, no
 *  time, no actions): the rows fit the rail's width. */
const INTO_FACES = 6;
const INTO_TRACKS = { status: 24, when: 0, actions: 0 } as const;

/**
 * INTO — one line, caption then one value that opens the group list. It never
 * wraps: the closed value is only the short name, and what sits in each group
 * is the list's detail line. The list is a pick list (`PickMenu`), Solo and a
 * New group first, then the gear groups in order.
 */
function IntoRow({ t, into }: { t: TranslateFn; into: IntoOption }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const pick = (g: GroupId) => {
    setAt(null);
    into.onPick(g);
  };
  /** One row per group: its kind's glyph, the name and a count, the small
   *  faces of who it holds, and a check on the current choice. */
  const groupRow = (g: IntoOption["groups"][number]) => (
    <PickMenuRow
      key={g.id}
      mark
      compactIcon
      faces={
        g.solo ? (
          <PersonRounded fontSize="small" data-into-glyph="solo" />
        ) : (
          <LayersRounded fontSize="small" data-into-glyph="gear" />
        )
      }
      title={g.label}
      detail={
        g.faces.length > 0 ? (
          <FaceStrip
            champs={g.faces.map((f) => f.champ)}
            size={CONTROLS.queueRail.avatar}
            count={INTO_FACES}
            total={g.faces.length}
            sourceOf={(_c, i) => g.faces[i].source}
            menu={false}
          />
        ) : (
          t("queue.groupEmptyDetail")
        )
      }
      status={
        into.value === g.id ? (
          <CheckRounded sx={{ fontSize: CONTROLS.actionGlyph }} data-into-glyph="check" />
        ) : undefined
      }
      tracks={INTO_TRACKS}
      selected={into.value === g.id}
      onClick={() => pick(g.id)}
    />
  );
  const rows = [
    groupRow(into.groups[0]),
    <PickMenuRow
      key="new"
      mark
      compactIcon
      faces={<AddRounded fontSize="small" data-into-glyph="new" />}
      title={t("optimizer.intoNew")}
      detail={t("optimizer.intoNewDetail")}
      tracks={INTO_TRACKS}
      onClick={() => pick(NEW_GROUP)}
    />,
    ...into.groups.slice(1).map(groupRow),
  ];
  return (
    <RailLine label={t("optimizer.into")}>
      <Explainer tip={t("optimizer.intoTip")} wrap>
        {/* The value of the row, in the value role the rows above use, with
            its pick list behind it: no frame, so the card reads as one list. */}
        <ButtonBase
          onClick={(e) => setAt(e.currentTarget)}
          aria-label={t("optimizer.intoAria", { group: into.label })}
          aria-haspopup="menu"
          sx={{
            minWidth: 0,
            maxWidth: "100%",
            borderRadius: CONTROLS.badgeRadius,
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          <Typography variant="tint" noWrap sx={TABULAR}>
            {into.label}
          </Typography>
          <ArrowDropDownRounded fontSize="small" />
        </ButtonBase>
      </Explainer>
      <PickMenu
        anchorEl={at}
        open={at != null}
        onClose={() => setAt(null)}
        rowCount={into.groups.length + 1}
        width={CONTROLS.runRail}
        alignEnd
        neverFilter
      >
        {rows}
      </PickMenu>
    </RailLine>
  );
}

/** The card's one press. `kept`: the subject is a queue entry already, so the
 *  press stays in its place, reads "Kept in queue" and does nothing. */
export type KeepOption = {
  kept: boolean;
  blocked: boolean;
  /** What keeping it will do, said before it is pressed (who is built above). */
  hint?: string;
  onClick: () => void;
};

/**
 * KEEP IN QUEUE — an outlined DO press (it happens once; the queue's filled ▶
 * is the one GO). Same size and place whether it asks or has been answered:
 * "Kept in queue" is the same box, dimmed, and its hover says why. A dead
 * press explains itself through the anchor span, as every dead control here.
 */
function KeepPress(props: {
  /** Passed rather than hooked: the page already holds one. */
  t: TranslateFn;
  keep: KeepOption;
  blockers: string[];
  topGap?: boolean;
}) {
  const { t, keep } = props;
  const label = keep.kept ? t("optimizer.kept") : t("optimizer.keep");
  const tip =
    keep.blocked && props.blockers.length > 0 ? (
      props.blockers.length === 1 ? (
        props.blockers[0]
      ) : (
        <TipList label={t("optimizer.beforeThisCanRun")} items={props.blockers} />
      )
    ) : keep.kept ? (
      t("optimizer.keptDetail")
    ) : keep.blocked && keep.hint ? (
      keep.hint
    ) : (
      (keep.hint ?? t("optimizer.keepDetail", { play: t("queue.play") }))
    );
  return (
    <Box sx={{ mt: props.topGap ? CONTROLS.gap.toolbar : 0, display: "flex" }}>
      <Explainer wrap fullWidth tip={tip}>
        <Button
          fullWidth
          disabled={keep.kept || keep.blocked}
          onClick={keep.onClick}
          aria-label={label}
        >
          {label}
        </Button>
      </Explainer>
    </Box>
  );
}

/** The PRE-FLIGHT COST rows: how many constraints narrow the search, how much
 *  of the vault survives them, and how many gear combinations that leaves to
 *  score. ALWAYS open: they used to fold behind a
 *  summary line while a search was live, which was one of the ways the Run
 *  card changed shape — and the selected subject is always something the
 *  user might press next, so its cost is never history. */
function CostRows({
  t,
  constraints,
  preview,
}: {
  /** The page's own translate function — see `RunPresses`. */
  t: TranslateFn;
  constraints: number;
  preview: PoolPreview | null;
}) {
  /** Pieces WORTH SEARCHING — owned, minus what the constraints rule out.
   *  Before a capture the dominance side is unknown, so the filtered pool
   *  count stands in. */
  const kept = preview
    ? preview.reduction
      ? preview.reduction.reduce((sum, r) => sum + r.kept, 0)
      : preview.report.total
    : null;
  const combos = combinationsText(preview?.combinations);

  return (
    <>
      <RailRow label={t("optimizer.constraintsLabel")} value={String(constraints)} />
      {/* Owned → worth searching in ONE line. */}
      <RailRow
        label={t("optimizer.candidatesLabel")}
        value={preview ? `${preview.report.owned} → ${kept}` : "…"}
      />
      <RailRow label={t("optimizer.combinationsLabel")} value={combos} />
    </>
  );
}

// `RailRow` lives in components.tsx: the Battle screen's rail draws the same
// label · value rows (option A of the layout proposal).

/** The Theorycraft button's hover: what it clears, one setting a line. */
function theorycraftTip(t: TranslateFn, s: OptimizerSettings, craft: ScenarioCraft): string {
  const src = theorycraftSources(s);
  const slots = (key: "slots.facetAscend" | "slots.ascendNone", ids: number[]) =>
    t("optimizer.tcSlots", { setting: t(key), slots: ids.map(slotName).join(", ") });
  return [
    t("optimizer.tcTip"),
    src.glyphs && t("glyphs.title"),
    src.ascendSlots.length > 0 && slots("slots.facetAscend", src.ascendSlots),
    src.ascendNoneSlots.length > 0 && slots("slots.ascendNone", src.ascendNoneSlots),
    src.level16 && t("upgrades.level16"),
    src.maxAscension && t("upgrades.maxAscension"),
    craft.masteries && t("scenario.masteries"),
    craft.blessing && t("scenario.blessingHeading"),
    craft.relic && t("scenario.relicHeading"),
    craft.raise && t("scenario.maxAscended"),
    craft.maxBooked && t("scenario.maxBooked"),
  ]
    .filter(Boolean)
    .join("\n");
}
