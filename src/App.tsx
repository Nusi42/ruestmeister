// App shell: slim sidebar (Home / Battle / Teams / … / Settings), a
// persistent status header, and the active page. All styling comes from the
// MUI theme — no colors or spacing of its own.
//
// ONE status model: the header carries live truth in
// three FIXED slots — runner · bridge · account — that never mount/unmount
// (no layout shift). Home carries the day's summary, Settings the config.
// The header's sync pill is the app's single Sync action.

import { COLOR_BLIND_ATTR, NO_VALUE, TABULAR, TOUCH_ATTR, useApplyTheme } from "./theme";
import { ChampFacesProvider } from "./champMenu";
import {
  Profiler,
  use,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { renderTimed } from "./turnTiming";
import type { Theme } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Badge from "@mui/material/Badge";
import BottomNavigation from "@mui/material/BottomNavigation";
import BottomNavigationAction from "@mui/material/BottomNavigationAction";
import AccountCircleRounded from "@mui/icons-material/AccountCircleRounded";
import MenuRounded from "@mui/icons-material/MenuRounded";
import SensorsRounded from "@mui/icons-material/SensorsRounded";
import CompareRounded from "@mui/icons-material/CompareRounded";
import { useWindowShape } from "./responsive";
import ButtonBase from "@mui/material/ButtonBase";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import LinearProgress from "@mui/material/LinearProgress";
import List from "@mui/material/List";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import HomeRounded from "@mui/icons-material/HomeRounded";
import ShieldRounded from "@mui/icons-material/ShieldRounded";
import EmojiEventsRounded from "@mui/icons-material/EmojiEventsRounded";
import PlaylistPlayRounded from "@mui/icons-material/PlaylistPlayRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import PlaceRounded from "@mui/icons-material/PlaceRounded";
import MenuBookRounded from "@mui/icons-material/MenuBookRounded";
import DiamondRounded from "@mui/icons-material/DiamondRounded";
import SystemUpdateAltRounded from "@mui/icons-material/SystemUpdateAltRounded";
import SettingsRounded from "@mui/icons-material/SettingsRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import Groups2Rounded from "@mui/icons-material/Groups2Rounded";
import ForumRounded from "@mui/icons-material/ForumRounded";
import SellRounded from "@mui/icons-material/SellRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import {
  api,
  listenHere,
  SYNC_PROGRESS_EVENT,
  type AppConfig,
  type NavAutohide,
  type AccountInGame,
  type StoreAccountRow,
  uiMsgFromError,
  type SyncProgress,
} from "./api";
import { placeLabel } from "./fightPlace";
import { useI18n, useT, type I18nKey, type TranslateFn } from "./i18n";
import { AppProvider, useApp } from "./state";
import {
  BinIcon,
  APP_NAME,
  BADGE_FRAME,
  ColorDot,
  ConfirmProvider,
  EDGE_BOTTOM,
  EDGE_TOP,
  EDGE_RIGHT,
  GestureLegend,
  InfoTip,
  Masthead,
  MaybeIconLabel,
  MenuRow,
  IconLabel,
  IconPopover,
  NavRow,
  PillsCompactContext,
  Sheet,
  PickMenu,
  PickMenuRow,
  SectionTitle,
  PillCounts,
  StatusAction,
  StatusSwitch,
  Explainer,
  useConfirm,
  useDayNowMs,
  whenLabel,
  whenStamp,
  WhenTip,
  markName,
  PAGE_TIMELINE,
  SCROLL_FITS,
  watchPageEnds,
} from "./components";
import {
  pauseQueue,
  queueSession,
  resumeQueue,
  searchWatch,
  toggleSearchPause,
  useQueueSelect,
} from "./optimizer/queue";
import { AboutDialog, type AboutTab } from "./aboutDialog";
import { openAccountExport, pickAccountImport, showAccountFiles } from "./accountFile";
import { MENU_ICONS } from "./menuIcons";
import {
  AccountStartDialog,
  StartNoteDialog,
  startResult,
  type StartNote,
  useAskStart,
  useStartProgress,
} from "./accountStart";
import { TakeOverDialog, useTakeOver } from "./takeOver";
import { BusyKeeper, UpdateKeeper, useOffer } from "./updates";
import { isMainWindow } from "./windowRole";
import { useAgentHost } from "./agentHost";
import { DropZone } from "./dropZone";
import { CONTROLS } from "./theme";
import { EASE_OUT_CSS, GOLD_LIT, REDUCED_MOTION } from "./motion";
import { FarmNavLabel } from "./fartEgg";
import { keepIfSame, useAppVersion } from "./uiSession";
import { getCurrentWindow } from "@tauri-apps/api/window";
import HomePage from "./pages/HomePage";
import BattlePage from "./pages/BattlePage";
import ChampionsPage from "./pages/ChampionsPage";
import GearPage from "./pages/GearPage";
import { NavMirrorPanel } from "./sellStage";
import { NavResources } from "./navResources";
import OptimizerPage from "./pages/OptimizerPage";
import PlacesPage from "./pages/PlacesPage";
import IndexPage from "./pages/IndexPage";
import RelicsPage from "./pages/RelicsPage";
import TeamsPage from "./pages/TeamsPage";
import RoutinePage from "./pages/RoutinePage";
import FarmPage from "./pages/FarmPage";
import SummonsPage from "./pages/SummonsPage";
import AutoAwesomeRounded from "@mui/icons-material/AutoAwesomeRounded";
import AgricultureRounded from "@mui/icons-material/AgricultureRounded";
import ArenaPage from "./pages/ArenaPage";
import {
  ArenaLogProvider,
  RoutineProvider,
  RoutinesProvider,
  routinesNow,
  runPaused,
  startsLine,
  useRoutine,
  useRoutines,
} from "./routineRun";
import { FarmRunProvider, useFarmRun } from "./farm/run";
import { accountNow, useAccount } from "./optimizer/useAccount";
import SellfileCreatorPage, { SfcResetProvider } from "./pages/SellfileCreatorPage";
import SettingsPage from "./pages/SettingsPage";

import { type Page } from "./pageIds";
import {
  ARENA_MANUAL,
  FARM_MANUAL,
  SFC_MANUAL,
  SUMMONS_MANUAL,
  BATTLE_MANUAL,
  CHAMPIONS_MANUAL,
  GEAR_MANUAL,
  INDEX_MANUAL,
  RELICS_MANUAL,
  OPTIMIZER_MANUAL,
  PLACES_MANUAL,
  ROUTINE_MANUAL,
  TEAMS_MANUAL,
} from "./pageManuals";
import { ManualButton, type PageManual } from "./pageManual";

// A PAGE IS NAMED ONCE: this is that one place —
// the sidebar entry and the app-bar title read the same label, and a page
// whose content is one browsable collection adds NO heading of its own
// below it (see `CollectionHeader`). What such a page would have said in
// its own ⓘ hangs off the app-bar title instead, so the explanation stays
// with the name.
/**
 * The pages, named ONCE (the app-bar title reads from here too).
 *
 * `label` and the tip fields are catalog KEYS, not text: this list is module
 * state and cannot call `t` itself, so the sidebar and the app bar translate
 * as they render. That also keeps a page's name a single declaration rather
 * than one per place it appears.
 */
const NAV: {
  page: Page;
  label: I18nKey;
  icon: ReactElement;
  tip?: (t: TranslateFn) => ReactNode;
  /** How the page works: the "?" beside the title (`pageManual.tsx`). */
  manual?: PageManual;
}[] = [
  { page: "home", label: "nav.home", icon: <HomeRounded fontSize="small" /> },
  {
    page: "battle",
    label: "nav.battle",
    icon: <ShieldRounded fontSize="small" />,
    manual: BATTLE_MANUAL,
  },
  {
    page: "routine",
    label: "nav.routine",
    icon: <PlaylistPlayRounded fontSize="small" />,
    manual: ROUTINE_MANUAL,
  },
  {
    page: "farm",
    label: "nav.farm",
    icon: <AgricultureRounded fontSize="small" />,
    manual: FARM_MANUAL,
  },
  {
    page: "arena",
    label: "nav.arena",
    icon: <EmojiEventsRounded fontSize="small" />,
    manual: ARENA_MANUAL,
  },
  {
    page: "champions",
    label: "nav.champions",
    icon: <GroupsRounded fontSize="small" />,
    manual: CHAMPIONS_MANUAL,
    tip: (t) => (
      <>
        <GestureLegend
          gestures={[
            [t("gesture.click"), t("gesture.clickSelectsOne")],
            [t("gesture.ctrlShift"), t("gesture.ctrlShiftExtends")],
            [t("gesture.doubleClick"), t("gesture.doubleClickOptimizes")],
            // The page's own legend (`champTable.tsx`, pick mode): a
            // champion's right-click is the row menu, not only tags.
            [t("gesture.rightClick"), t("champTable.rightClickRowMenuMid")],
            // The table has had these all along; the Gear screen's legend
            // lists them, so this one must too — the same keys, one list.
            [t("gesture.arrows"), t("gesture.arrowsMoveCursor")],
            [t("gesture.space"), t("gesture.spaceSelectsRow")],
            [t("champTable.enter"), t("champTable.enterOptimizesMid")],
            [t("gesture.selectionKeys"), t("gesture.selectionKeysDo")],
          ]}
        />
      </>
    ),
  },
  {
    page: "gear",
    label: "nav.gear",
    icon: <CheckroomRounded fontSize="small" />,
    manual: GEAR_MANUAL,
    tip: (t) => (
      <>
        <GestureLegend
          gestures={[
            [t("gesture.click"), t("gesture.clickSelectsOne")],
            [t("gesture.ctrlShift"), t("gesture.ctrlShiftExtends")],
            [t("gesture.rightClick"), t("gesture.rightClickTagMenu")],
            [t("gesture.arrows"), t("gesture.arrowsMoveCursor")],
            [t("gesture.space"), t("gesture.spaceSelectsCard")],
            [t("gesture.selectionKeys"), t("gesture.selectionKeysDo")],
          ]}
        />
      </>
    ),
  },
  {
    page: "teams",
    label: "nav.teams",
    icon: <Groups2Rounded fontSize="small" />,
    manual: TEAMS_MANUAL,
  },
  {
    page: "optimizer",
    label: "nav.optimizer",
    icon: <TuneRounded fontSize="small" />,
    manual: OPTIMIZER_MANUAL,
  },
  {
    page: "relics",
    label: "nav.relics",
    icon: <DiamondRounded fontSize="small" />,
    manual: RELICS_MANUAL,
  },
  {
    page: "summons",
    label: "nav.summons",
    icon: <AutoAwesomeRounded fontSize="small" />,
    manual: SUMMONS_MANUAL,
  },
  {
    page: "index",
    label: "nav.index",
    icon: <MenuBookRounded fontSize="small" />,
    manual: INDEX_MANUAL,
  },
  {
    page: "places",
    label: "nav.places",
    icon: <PlaceRounded fontSize="small" />,
    manual: PLACES_MANUAL,
  },
  {
    page: "sfc",
    label: "nav.sellfileCreator",
    icon: <SellRounded fontSize="small" />,
    manual: SFC_MANUAL,
  },
  { page: "settings", label: "nav.settings", icon: <SettingsRounded fontSize="small" /> },
];

/** Pages that only appear when a setting turns them on. The entry still lives
 *  in `NAV` — that is the one place a page is named, app-bar title included —
 *  so this is a FILTER over it, never a second list. */
const OPTIONAL_PAGES: Partial<Record<Page, (config: AppConfig | null) => boolean>> = {
  sfc: (config) => config?.sfc.embed === true,
};

/** The sidebar's entries for the current config. */
function navFor(config: AppConfig | null) {
  return NAV.filter((item) => OPTIONAL_PAGES[item.page]?.(config) ?? true);
}

/** Which page the `"creator"` autohide answer actually names.
 *
 *  The setting's value is a WORD and the page is an id, so something has to
 *  say they are the same thing. Said once, here, rather than as a bare
 *  `shown === "sfc"` at the one call site: the answer would still type-check
 *  after the page was renamed, and the nav would just quietly stop hiding on
 *  the page the setting is named after. */
const AUTOHIDE_PAGE: Record<Exclude<NavAutohide, "never" | "always">, Page> = {
  creator: "sfc",
};

/** Does the nav get out of the way on this page, under this answer? */
function navHides(autohide: NavAutohide, page: Page): boolean {
  if (autohide === "always") return true;
  if (autohide === "never") return false;
  return AUTOHIDE_PAGE[autohide] === page;
}

/**
 * The auto-hidden nav's open/closed state, driven by the pointer.
 *
 * Two elements share it — the app name that summons the nav and the nav
 * itself — with a GAP between them the pointer crosses on the way. A raw
 * `mouseleave` on either would slam it shut mid-journey, so leaving starts a
 * short countdown that entering the other one cancels. Entering is immediate;
 * only the closing waits.
 *
 * Turning autohide off (or navigating to a page that does not hide) drops the
 * open flag, so the nav never comes back standing AND flagged open.
 */
function useNavHover(hides: boolean) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timerRef.current != null) clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  // Read the closed state during render rather than correcting it in an
  // effect: there is no frame where a nav that has stopped hiding is still
  // painted flagged open. (The same shape as `Shell`'s optional-page
  // fallback, and for the same reason.)
  const [wasHiding, setWasHiding] = useState(hides);
  if (wasHiding !== hides) {
    setWasHiding(hides);
    if (!hides && open) setOpen(false);
  }
  useEffect(() => cancel, []);
  const enter = () => {
    cancel();
    setOpen(true);
  };
  const leave = () => {
    cancel();
    timerRef.current = setTimeout(() => setOpen(false), CONTROLS.nav.closeDelayMs);
  };
  return {
    open,
    enter,
    leave,
    close: () => {
      cancel();
      setOpen(false);
    },
  };
}

/**
 * Opens the About box by itself, once, when the app has something to say:
 * the README on a first start, the release notes after an update.
 *
 * `about.seen_version` is the whole state, and its SHAPE answers both
 * questions (see `appconfig::About`): empty is a fresh install, a version
 * that is not the running one is an update, and the running version is a user
 * who has already been shown this build's notes.
 *
 * It writes that version back AS IT OPENS rather than when the box closes. A
 * reader who shuts the dialog without reading it has still been shown it, and
 * a write on close would re-open it on every start until someone read it —
 * the one failure mode that turns a welcome into nagging. The write also
 * makes this self-limiting: the config it just saved no longer matches, so
 * the effect cannot fire twice.
 *
 * Both inputs arrive late and independently (config is null until it settles,
 * the version is a round trip), so this waits for the pair rather than
 * deciding on a half-known state — a missing version must never read as "not
 * the seen one" and announce an update that did not happen.
 *
 * `wait` while the first start's question about the old app's data is open:
 * its answer may bring a config that has seen a version.
 */
function useAboutOnItsOwn(wait: boolean): [AboutTab | null, (tab: AboutTab | null) => void] {
  const { config, saveConfig } = useApp();
  const version = useAppVersion();
  // The box's open state lives HERE rather than in the shell, so the tab it
  // opens on has one owner: this hook sets it on a first start or an update,
  // the app name sets it on a click, and closing clears it.
  const [tab, setTab] = useState<AboutTab | null>(null);
  // Once per app start, whatever re-renders follow: the config write below
  // settles asynchronously, and without this latch the frames before it lands
  // would each see the old value and ask again.
  const askedRef = useRef(false);
  useEffect(() => {
    if (wait || askedRef.current || config == null || version == null) return;
    const seen = config.about.seen_version;
    if (seen === version) return;
    askedRef.current = true;
    // Empty = never opened here: the reader needs to know what this app IS
    // before what changed in it.
    // The app STARTING is the event, and its two inputs arrive asynchronously
    // — there is no render-time answer to derive this from.
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-you-might-not-need-an-effect/no-derived-state -- see above
    setTab(seen === "" ? "about" : "history");
    void saveConfig({ ...config, about: { ...config.about, seen_version: version } });
  }, [wait, config, version, saveConfig]);
  return [tab, setTab];
}

/**
 * The app name as a button: the way in to About / What's new — the app tells
 * you what it is when you ask it who it is.
 *
 * ONE declaration, because the name has two homes now: the nav's masthead
 * while the nav is standing, and the app bar's left corner while it is
 * auto-hidden (where it doubles as the hover target that flies the nav back
 * in). Two copies would have drifted the moment either grew a detail.
 */
function MastheadButton({
  onAbout,
  version,
  t,
  homeRef,
  ownCell = false,
  onMouseEnter,
  onMouseLeave,
}: {
  onAbout: () => void;
  version: string | null | undefined;
  t: TranslateFn;
  /** Where the About box flies to when it closes. Both shapes of this button
   *  write to the SAME ref and only one is ever mounted, so the dialog
   *  measures whichever name is actually on screen rather than guessing which
   *  corner the nav left it in. */
  homeRef?: RefObject<HTMLButtonElement | null>;
  /** Standing in the nav's own header cell rather than inside the app bar.
   *  That cell is the button's to fill — its page padding and the bottom rule
   *  that runs on across the window. In the app bar the
   *  bar already draws both, and a second padding would shift the name off the
   *  corner it has always sat in. */
  ownCell?: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  return (
    <ButtonBase
      ref={homeRef}
      onClick={onAbout}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      // The name is also the KEYBOARD way to the hidden nav: focusing it
      // opens the nav, so tabbing into the window still reaches the pages.
      onFocus={onMouseEnter}
      aria-label={
        version == null
          ? t("about.openAria", { app: APP_NAME })
          : t("about.openAriaVersion", { app: APP_NAME, version })
      }
      sx={{
        justifyContent: "flex-start",
        height: CONTROLS.nav.headerH,
        flexShrink: 0,
        ...(ownCell ? { px: CONTROLS.pad.page, ...EDGE_BOTTOM } : {}),
      }}
    >
      <Masthead version={version} />
    </ButtonBase>
  );
}

/**
 * The left nav.
 *
 * `floating` is the auto-hidden shape: the column leaves the layout and
 * becomes an overlay that slides in over the page, so nothing under it
 * reflows as it arrives — a page mid-scroll stays exactly where it was.
 * `open` drives that slide; standing (non-floating) it is always in place.
 *
 * The masthead is the ONE thing the two shapes differ on beyond position:
 * floating, the app name has already moved to the app bar to BE the hover
 * target, and drawing it twice would put two app names on screen at once.
 */
function Sidebar({
  page,
  onNavigate,
  onAbout,
  homeRef,
  floating = false,
  open = true,
  onMouseEnter,
  onMouseLeave,
  rail = false,
}: {
  /** The 56 px icon rail. */
  rail?: boolean;
  page: Page;
  onNavigate: (p: Page) => void;
  onAbout: () => void;
  /** Passed straight to the name it holds — see `MastheadButton`. */
  homeRef?: RefObject<HTMLButtonElement | null>;
  floating?: boolean;
  open?: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  const { config } = useApp();
  const entries = navFor(config);
  const version = useAppVersion();
  const t = useT();
  return (
    <Stack
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      // Hidden from more than sight: a nav slid off-screen must not be a
      // stop on the way through the page with a keyboard either.
      aria-hidden={floating && !open}
      inert={floating && !open ? true : undefined}
      sx={{
        width: rail ? CONTROLS.layout.railW : CONTROLS.nav.width,
        flexShrink: 0,
        ...EDGE_RIGHT,
        bgcolor: "background.paper",
        height: "100%",
        ...(floating && {
          position: "absolute",
          left: 0,
          top: 0,
          zIndex: (theme) => theme.zIndex.appBar,
          boxShadow: open ? 6 : 0,
          transform: open ? "none" : `translateX(-${CONTROLS.nav.width}px)`,
          transition: `transform ${CONTROLS.nav.slideMs}ms ${EASE_OUT_CSS}`,
          [REDUCED_MOTION]: { transition: "none" },
        }),
      }}
    >
      {/* The masthead sits on the app bar's baseline — one horizontal rule
          runs across the whole window instead of the sidebar's name floating
          at its own height. */}
      {/* The name is also the way in to About / What's new — the app tells
          you what it is when you ask it who it is. */}
      {!floating && !rail && (
        <MastheadButton onAbout={onAbout} homeRef={homeRef} version={version} t={t} ownCell />
      )}
      {rail && (
        <IconLabel
          label={APP_NAME}
          detail={version ? `v${version}` : undefined}
          placement="right"
          fullWidth
        >
          <ButtonBase
            ref={homeRef}
            onClick={onAbout}
            aria-label={t("about.openAria", { app: APP_NAME })}
            sx={{ height: CONTROLS.nav.headerH, width: "100%", ...EDGE_BOTTOM }}
          >
            <Typography variant="h6" component="span" sx={{ color: GOLD_LIT }}>
              ◆
            </Typography>
          </ButtonBase>
        </IconLabel>
      )}
      {/* A NAVIGATION landmark, not a bare list: it is the one way between
          pages, and a page's own controls may share a page's name (the
          roster's Gear column sorts under a "Gear" button) — the landmark is
          what tells the two apart, for a screen reader and a spec alike. */}
      {/* The pages, Mirror and the resources SCROLL under the masthead:
          at the window's least height (540px) they
          are taller than the rail, and a rail that only grew clipped the
          resources at its foot. */}
      <List
        component="nav"
        dense
        sx={{
          px: rail ? 0.5 : CONTROLS.pad.box,
          py: CONTROLS.pad.box,
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
        }}
      >
        {entries.map((item) => (
          <NavRow
            key={item.page}
            iconOnly={rail}
            selected={page === item.page}
            onClick={() => onNavigate(item.page)}
            icon={item.icon}
            label={
              rail ? (
                t(item.label)
              ) : item.page === "farm" ? (
                <FarmNavLabel farm={t(item.label)} fart={t("nav.fart")} />
              ) : (
                t(item.label)
              )
            }
          />
        ))}
        {/* The chat is a WINDOW, not a page: it hosts a model of its own and
            must keep running while the user works here, so it opens beside
            the app rather than inside it. Never `selected` for that reason.
            It drives the app through an in-process command, never through
            the MCP socket, so it has its own switch (`agent.ai_chat`, off by
            default) and follows that alone. */}
        {/* In the icon rail the name and the tip share the row's one hover. */}
        {config?.agent.ai_chat &&
          (rail ? (
            <NavRow
              iconOnly
              onClick={() => void api.chatOpen()}
              icon={<ForumRounded fontSize="small" />}
              label={t("nav.chat")}
              detail={t("nav.chatTip")}
            />
          ) : (
            <Explainer wrap fullWidth tip={t("nav.chatTip")}>
              <NavRow
                onClick={() => void api.chatOpen()}
                icon={<ForumRounded fontSize="small" />}
                label={t("nav.chat")}
              />
            </Explainer>
          ))}
        {/* Mirror and the selection, under the creator
            — its room held on every page, so the resources under it stay
            put. No creator page, no room: nothing
            would ever fill it. */}
        {!rail && entries.some((item) => item.page === "sfc") && (
          <NavMirrorPanel shown={page === "sfc"} />
        )}
        {!rail && config?.nav.resources === true && <NavResources />}
        {/* The icon rail keeps the Mirror behind its picture, its room held on
            every page as the wide rail holds it. The resources it drops: they
            are a glance, and a glance behind a press is no glance — Home
            shows them all. */}
        {rail && entries.some((item) => item.page === "sfc") && (
          <IconPopover
            navRow
            side="right"
            hidden={page !== "sfc"}
            label={t("nav.mirror")}
            icon={<CompareRounded fontSize="small" />}
          >
            <NavMirrorPanel shown={page === "sfc"} />
          </IconPopover>
        )}
      </List>
    </Stack>
  );
}

/**
 * Optimizer slot: the solver is the app's OTHER long-running engine, and it
 * keeps searching while the user works on any other page (the runner loop is
 * module state in `optimizer/queue`). Without a header reading, a queue left
 * driving in the background was invisible from everywhere but the Optimizer
 * itself.
 *
 * The label is the FIXED word, and the dot alone carries the state:
 * the neighbouring badges read that way, and a slot whose text
 * changes re-measures the cluster every time the solver starts or stops.
 *
 * ORPHAN searches count as active too: a search adopted after a webview
 * reload has no drive loop, but it owns the solver just the same.
 *
 * PRESSING IT PARKS THE SEARCH — the whole point of a
 * status cluster you can act on: the machine is wanted for something else,
 * and the reading that told you the solver is eating it is the thing under
 * the pointer. It goes through the very same door the Run card's own Pause
 * uses (`pauseQueue` / `toggleSearchPause`), so the two presses cannot come
 * to mean different things.
 *
 * Idle, there is nothing to park and the button simply says so — disabled
 * rather than absent, because a slot that stops being pressable must not stop
 * being THERE and re-measure the cluster.
 */
function OptimizerSlot() {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  // The queue module mutates its state in place and ticks on every progress
  // event of a run; the chip re-renders only when what it shows changes.
  // Parked covers both halves: a held QUEUE (nothing new starts) and a parked
  // SEARCH. `pauseQueue` sets both, so either alone still reads as parked.
  const shown = useQueueSelect(() =>
    !(queueSession.running || searchWatch.live)
      ? "idle"
      : queueSession.pauseAfter || searchWatch.paused
        ? "parked"
        : "active",
  );
  const t = useT();
  const compact = use(PillsCompactContext);
  const active = shown !== "idle";
  const parked = shown === "parked";
  const toggle = () => {
    if (parked) resumeQueue();
    else if (queueSession.running) pauseQueue();
    else if (searchWatch.live) toggleSearchPause();
  };
  return (
    // `MaybeIconLabel` rather than a bare Tooltip: idle, this button is
    // DISABLED and swallows its own hover events, so the explanation for why
    // it cannot be pressed would never appear (house rule — a disabled
    // control is explained through its anchor span). The slot's WORD titles
    // the plate and the reading is its detail line, like the two switches
    // beside it: the title line is a NAME, so a sentence goes under it.
    <MaybeIconLabel
      label={t("status.optimizer")}
      detail={
        active
          ? parked
            ? t("optimizerSlot.parked")
            : t("optimizerSlot.searching")
          : t("optimizerSlot.idle")
      }
    >
      <Button
        variant="text"
        onClick={toggle}
        disabled={!active}
        // The badge NAMES ITSELF, and not with its visible word: "Optimizer"
        // is also the sidebar entry's name, and two buttons of one name are
        // one too many for a screen reader and a by-role lookup alike.
        aria-label={t("status.optimizerAria")}
        aria-pressed={active ? parked : undefined}
        // A status READING that happens to take a press: it wears the badge
        // height beside the bridge badge, not the control height — the one
        // Button the control-heights spec lets be 24.
        data-status-badge
        sx={{
          ...BADGE_FRAME,
          px: CONTROLS.headerBtn.padX,
          gap: CONTROLS.headerBtn.gap,
          flex: "0 0 auto",
          // A disabled slot keeps the badge's frame and full opacity: it is
          // still a live READING, and MUI's default disabled fade would make
          // the one honest "nothing is running" look like a broken control.
          "&.Mui-disabled": { color: "text.secondary", borderColor: "divider" },
        }}
      >
        <ColorDot color={!active ? "text.disabled" : parked ? "warning.main" : "success.main"} />
        {compact ? (
          <TuneRounded fontSize="inherit" />
        ) : (
          <Typography
            variant="label"
            noWrap
            sx={{ color: active ? "text.primary" : "text.secondary" }}
          >
            {t("status.optimizer")}
          </Typography>
        )}
      </Button>
    </MaybeIconLabel>
  );
}

/**
 * The routine's pill, left of the optimizer's: shown once the account has a
 * routine (or one plays). Playing, a press pauses and resumes it through the
 * Routine page's own `pause`; idle, it plays the routine that page has
 * selected (`currentId`), through the page's own `start` — the shutdown
 * question included. Shows the app's one copy of the routines
 * (`RoutinesProvider`), so an edit on the Routine page shows here at once;
 * Play starts from the routine as stored at the press.
 */
function RoutineSlot() {
  const t = useT();
  const ctl = useRoutine();
  const { viewAccount, syncEpoch, config } = useApp();
  // Listed by the account the app views — known from the start; the decoded
  // account (`data`) arrives only once a page reads it, and only Play needs it.
  const { data, heroOf } = useAccount({ fetch: false });
  const [routines] = useRoutines(viewAccount);
  const nowMs = useDayNowMs();
  const run = ctl.run && !ctl.run.done ? ctl.run : null;
  const list = routines?.list ?? [];
  const current = list.find((r) => r.id === routines?.currentId) ?? list[0] ?? null;
  const playing = list.find((r) => r.id === run?.routineId) ?? current;
  if (!run && !current) return null;
  const later = ctl.later?.accountId === viewAccount ? ctl.later : null;
  const laterName = later && list.find((r) => r.id === later.routineId)?.name;
  const paused = run != null && runPaused(run.clock);
  const press = async () => {
    if (run) return ctl.pause(!paused);
    if (!current) return;
    // Right after the app starts no page has read the account yet.
    const deps = data ? { data, heroOf } : await accountNow(syncEpoch, viewAccount, config);
    if (!deps) return;
    // The copy on screen may trail an agent tool's save; the store does not.
    // Unreadable, the store yields to the copy on screen.
    const stored = await routinesNow(deps.data.accountId).then(
      (doc) => doc.list.find((r) => r.id === current.id),
      () => current,
    );
    if (stored) await ctl.start(stored, deps);
  };
  return (
    <StatusSwitch
      name={t("status.routine")}
      icon={<PlaylistPlayRounded fontSize="inherit" />}
      aria={t("status.routineAria")}
      paused={paused}
      start={!run}
      onToggle={() => void press().catch(console.warn)}
      color={run ? "success" : "default"}
      tip={
        run
          ? t(paused ? "routineSlot.paused" : "routineSlot.running", {
              name: markName(playing?.name ?? ""),
            })
          : laterName != null && later
            ? // Marked strings, not `nameMarks` nodes: a node in a template
              // literal prints "[object Object]". The hover draws the marks.
              `${startsLine(t, laterName, later.atMs, nowMs)}\n${t("routineSlot.idle", { name: markName(current?.name ?? "") })}`
            : t("routineSlot.idle", { name: markName(current?.name ?? "") })
      }
    />
  );
}

/**
 * The farm run's pill, left of the routine's: shown while a farm run plays.
 * A press pauses and resumes it, as the run strip's Pause does.
 */
function FarmSlot() {
  const t = useT();
  const ctl = useFarmRun();
  const run = ctl.run && !ctl.run.done ? ctl.run : null;
  if (!run) return null;
  const at = run.at == null ? null : run.list[run.at];
  const name = at ? placeLabel(t, at.place) : "";
  return (
    <StatusSwitch
      name={t("status.farm")}
      icon={<AgricultureRounded fontSize="inherit" />}
      aria={t("status.farmAria")}
      paused={run.paused}
      onToggle={() => ctl.pause(!run.paused)}
      color="success"
      // name-mark-allow: a farm place, not a name the user gave
      tip={t(run.paused ? "farmSlot.paused" : "farmSlot.running", { name })}
    />
  );
}

/** How far a long read of the account is, left of the routine: there while one
 *  runs (the first read, the Sync button), never for the short ones the app
 *  makes by itself. */
function SyncProgressSlot() {
  const t = useT();
  const [read, setRead] = useState<SyncProgress | null>(null);
  useEffect(() => {
    const un = listenHere<SyncProgress | null>(SYNC_PROGRESS_EVENT, (e) => setRead(e.payload));
    return () => void un.then((stop) => stop());
  }, []);
  if (!read) return null;
  const percent = Math.floor(read.share * 100);
  const label = t("status.reading");
  return (
    <IconLabel
      label={label}
      detail={t(read.phase === "gear" ? "status.readingGear" : "status.readingStats", {
        done: read.done,
        total: read.total,
      })}
    >
      <Stack
        direction="row"
        data-status-badge
        data-testid="sync-progress"
        sx={{
          ...BADGE_FRAME,
          alignItems: "center",
          px: CONTROLS.headerBtn.padX,
          gap: CONTROLS.headerBtn.gap,
          flex: "0 0 auto",
        }}
      >
        <LinearProgress
          variant="determinate"
          value={percent}
          aria-label={label}
          sx={{ width: CONTROLS.headerBar, borderRadius: CONTROLS.microRadius }}
        />
        <Typography variant="label" noWrap sx={TABULAR}>
          {t("optimizer.percent", { n: percent })}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

/** A newer version of the app, left of everything else: shown until it is
 *  installed, put off or skipped. A press shows it on Home. */
function UpdateSlot({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const offer = useOffer();
  const compact = use(PillsCompactContext);
  if (!offer) return null;
  const label = t("update.pill");
  return (
    <IconLabel
      label={label}
      detail={t("update.pillTip", { version: offer.version, home: t("nav.home") })}
    >
      <Button
        variant="text"
        onClick={onOpen}
        aria-label={label}
        data-status-badge
        sx={{
          ...BADGE_FRAME,
          px: CONTROLS.headerBtn.padX,
          gap: CONTROLS.headerBtn.gap,
          flex: "0 0 auto",
        }}
      >
        <SystemUpdateAltRounded fontSize="inherit" />
        {!compact && (
          <Typography variant="label" noWrap>
            {label}
          </Typography>
        )}
      </Button>
    </IconLabel>
  );
}

/** An account's name: the in-game name a sync captured, or a catalog phrase
 *  while none has — never its id, which rides the hover instead. */
function accountName(t: TranslateFn, label: string | null | undefined): string {
  return label ?? t("account.unnamed");
}

/** How often the open account menu asks which games are open. */
const IN_GAME_LOOK_MS = 2_000;

/** The accounts whose games are open, kept fresh while `watching`. */
function useAccountsInGame(watching: boolean): AccountInGame[] {
  const [inGame, setInGame] = useState<AccountInGame[]>([]);
  useEffect(() => {
    if (!watching) return;
    let alive = true;
    const look = () =>
      void api
        .accountsInGame()
        .then((next) => alive && setInGame((prev) => keepIfSame(prev, next)))
        .catch(console.warn);
    // Asked of the backend, not derived from `watching`.
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- see above
    look();
    const timer = setInterval(look, IN_GAME_LOOK_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [watching]);
  return inGame;
}

/** An account's own window says whose it is, for the taskbar. */
function useAccountTitle() {
  const t = useT();
  const { accounts, viewAccount, account, liveAccount } = useApp();
  const label =
    accounts.find((a) => a.account_id === viewAccount)?.label ??
    (viewAccount === liveAccount ? account?.name : null);
  const name = accountName(t, label);
  useEffect(() => {
    if (isMainWindow()) return;
    getCurrentWindow()
      .setTitle(t("account.windowTitle", { account: name, app: APP_NAME }))
      .catch(() => {});
  }, [t, name]);
}

/**
 * Account slot: which stored account the app views (follows the game,
 * switchable here). The Sync action is the pill beside it (`SyncChip`).
 */
function AccountButton() {
  const t = useT();
  const {
    accounts,
    viewAccount,
    setViewAccount,
    showAccount,
    account,
    liveAccount,
    syncError,
    forgetAccount,
  } = useApp();
  const confirm = useConfirm();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const inGame = useAccountsInGame(anchor != null);
  const [showError, setShowError] = useState<unknown>(null);

  /** Its open game here, or the window that has it; without one, what the app
   *  keeps of it. */
  const pick = async (id: string) => {
    setAnchor(null);
    setShowError(null);
    const game = inGame.find((g) => g.account_id === id);
    if (!game || game.here || id === liveAccount) return setViewAccount(id);
    try {
      await showAccount(id);
    } catch (e) {
      setShowError(e);
    }
  };
  const progress = useStartProgress();
  const [note, setNote] = useState<StartNote | null>(null);
  const askStart = useAskStart();
  const starting = progress != null;
  const nameOf = (id: string | null) =>
    id == null ? null : accountName(t, rows.find((r) => r.account_id === id)?.label);
  /** Starts the account's game, or one for whichever account the user picks,
   *  and shows it. */
  const start = async (id: string | null) => {
    setAnchor(null);
    setShowError(null);
    if (!(await askStart())) return;
    try {
      const got = startResult(id, await api.accountStart(id));
      if (got.kind === "noLogin")
        setNote({ title: t("account.startNoLoginTitle"), text: t("account.startNoLogin") });
      if (got.kind === "open" || got.kind === "other") await showAccount(got.accountId);
      if (got.kind === "other")
        setNote({
          title: t("account.startOtherTitle"),
          text: t("account.startOtherDetail", { account: markName(accountName(t, got.name)) }),
        });
    } catch (e) {
      setNote({ title: t("account.startFailedTitle"), text: uiMsgFromError(t, e) });
    }
  };
  const openOwn = async (id: string) => {
    setAnchor(null);
    setShowError(null);
    try {
      await api.accountWindowOpen(id);
    } catch (e) {
      setShowError(e);
    }
  };
  // One in game that no sync has read yet has a row too.
  const rows: Pick<StoreAccountRow, "account_id" | "label" | "last_sync_ms" | "imported_ms">[] = [
    ...accounts,
    ...inGame
      .filter((g) => !accounts.some((a) => a.account_id === g.account_id))
      .map((g) => ({ account_id: g.account_id, label: g.name, last_sync_ms: 0, imported_ms: 0 })),
  ];

  /** Forgets a stored account — asks first (the house rule for a delete),
   *  since its presets, builds and history go with it. The one IN GAME is
   *  refused: the next poll would sync it straight back, so the control
   *  explains instead of pretending. */
  const forget = async (id: string, label: string) => {
    setAnchor(null);
    const ok = await confirm({
      title: t("account.forgetTitle", { account: markName(label) }),
      detail: t("account.forgetDetail"),
      action: t("account.forgetAction"),
    });
    if (!ok) return;
    await forgetAccount(id);
  };
  const row = accounts.find((a) => a.account_id === viewAccount);
  const viewingLive = viewAccount != null && viewAccount === liveAccount;
  // "no account yet" means the app has NOTHING to view — not merely that the
  // store list has yet to arrive. `accounts` is fetched on mount while the
  // bridge poll lands independently, so there is a window where `viewAccount`
  // is already the live id and `row` is still undefined; naming the button off
  // `row` alone made the header read "no account yet" while the Home heading
  // named the very same account (e2e: keyed-results, "a slow account switch").
  // The live account carries its own name, so a live view never waits.
  // A name is words, an id is evidence: an account no sync has named yet
  // reads as one, never as its id.
  const name =
    row?.label ??
    (viewingLive ? account?.name : null) ??
    (row || viewAccount ? accountName(t, null) : t("account.none"));
  const failed = syncError ?? (showError != null ? uiMsgFromError(t, showError) : null);
  const tip = failed
    ? failed
    : viewingLive
      ? t("account.viewingLive")
      : // Same distinction as `name` above: an account being viewed but not yet
        // found in the store list is a stored account, not the empty state.
        row || viewAccount
        ? t("account.viewingStored")
        : t("account.readOneToStart");
  const compact = use(PillsCompactContext);
  return (
    <>
      <Explainer
        tip={
          compact ? (
            <Stack component="span">
              <span>{name}</span>
              <span>{tip}</span>
            </Stack>
          ) : (
            tip
          )
        }
      >
        <Button
          onClick={(e) => setAnchor(e.currentTarget)}
          aria-label={compact ? name : undefined}
          sx={{
            width: compact ? "auto" : CONTROLS.slots.headerAccount,
            justifyContent: "flex-start",
            px: CONTROLS.headerBtn.padX,
            gap: CONTROLS.headerBtn.gap,
            flex: "0 0 auto",
          }}
        >
          <ColorDot
            color={failed ? "error.main" : viewingLive ? "success.main" : "text.disabled"}
          />
          {compact ? (
            <AccountCircleRounded fontSize="small" />
          ) : (
            <Typography variant="label" noWrap sx={{ flex: 1, textAlign: "left" }}>
              {name}
            </Typography>
          )}
          <ArrowDropDownRounded fontSize="small" sx={{ flex: "0 0 auto" }} />
        </Button>
      </Explainer>
      <PickMenu
        anchorEl={anchor}
        open={anchor != null}
        onClose={() => setAnchor(null)}
        rowCount={rows.length}
      >
        {rows.map((a) => {
          // The one name a row says, its hover and its Forget alike.
          const name = accountName(t, a.label);
          const game = inGame.find((g) => g.account_id === a.account_id);
          const live = a.account_id === liveAccount || game != null;
          const other = game != null && !game.here && a.account_id !== liveAccount;
          const stored = accounts.includes(a as StoreAccountRow);
          const unnamed = a.label == null;
          return (
            <PickMenuRow
              key={a.account_id}
              selected={a.account_id === viewAccount}
              onClick={() => void pick(a.account_id)}
              title={name}
              mark
              compactIcon
              faces={<ColorDot color={live ? "success.main" : "text.disabled"} />}
              tracks={CONTROLS.accountRow}
              // The account this one IS in the game right now, or when it was
              // last read — through `whenStamp`, the app's one absolute stamp,
              // rather than a `toLocaleString` of its own.
              detail={
                live
                  ? t(game?.elsewhere ? "account.inGameElsewhere" : "account.inGame")
                  : progress?.account === a.account_id
                    ? t("account.startingRow")
                    : a.imported_ms
                      ? t("account.importedAt", { when: whenStamp(t, a.imported_ms) })
                      : t("account.syncedAt", { when: whenStamp(t, a.last_sync_ms) })
              }
              // The stamp's own hover — in UTC too, and how long ago — in the
              // row's ONE plate: a markup detail would leave the row's text
              // line for its face-strip track and lose its ellipsis. An
              // account with no name carries its id there, as evidence.
              {...((!live || unnamed || other) && {
                tip: name,
                tipDetail: (
                  <Stack component="span">
                    {unnamed && <span>{a.account_id}</span>}
                    {other && (
                      <span>
                        {t(game.elsewhere ? "account.ownWindowFront" : "account.showGame")}
                      </span>
                    )}
                    {other && !game.elsewhere && <span>{t("account.showGameOwn")}</span>}
                    {!live && <WhenTip ms={a.imported_ms || a.last_sync_ms} />}
                  </Stack>
                ),
              })}
              actions={[
                live
                  ? {
                      icon: <OpenInNewRounded fontSize="small" />,
                      label: t("account.ownWindow", { account: markName(name) }),
                      detail: !other
                        ? t("account.ownWindowHere")
                        : game.elsewhere
                          ? t("account.ownWindowFront")
                          : t("account.ownWindowDetail"),
                      disabled: !other,
                      onClick: () => void openOwn(a.account_id),
                    }
                  : {
                      icon: <MENU_ICONS.play fontSize="small" />,
                      label: t("account.start", { account: markName(name) }),
                      detail: t(starting ? "account.startBusy" : "account.startDetail"),
                      disabled: starting,
                      onClick: () => void start(a.account_id),
                    },
                ...(a.imported_ms
                  ? [
                      {
                        icon: <FolderOpenRounded fontSize="small" />,
                        label: t("accountFile.showFiles", { account: markName(name) }),
                        detail: t("accountFile.showFilesDetail"),
                        onClick: () => {
                          setAnchor(null);
                          void showAccountFiles(t, a.account_id);
                        },
                      },
                    ]
                  : []),
                {
                  icon: <MENU_ICONS.exportFile fontSize="small" />,
                  label: t("accountFile.exportTitle", { account: markName(name) }),
                  detail: stored ? t("accountFile.exportMenuDetail") : t("account.notSynced"),
                  disabled: !stored,
                  onClick: () => {
                    setAnchor(null);
                    openAccountExport(a.account_id, name);
                  },
                },
                {
                  icon: <BinIcon fontSize="small" />,
                  label: t("account.forget", { account: markName(name) }),
                  detail: live ? t("account.cannotForgetLiveWhy") : t("account.forgetThisOne"),
                  disabled: live,
                  destructive: true,
                  onClick: () => void forget(a.account_id, name),
                },
              ]}
            />
          );
        })}
        {rows.length > 0 && <Divider />}
        <MenuRow
          icon={<MENU_ICONS.play />}
          label={t("account.startAnother")}
          detail={t(starting ? "account.startBusy" : "account.startAnotherDetail")}
          disabled={starting}
          onClick={() => void start(null)}
        />
        <MenuRow
          icon={<MENU_ICONS.importFile />}
          label={t("accountFile.importMenu")}
          detail={t("accountFile.importMenuDetail")}
          onClick={() => {
            setAnchor(null);
            void pickAccountImport(t);
          }}
        />
      </PickMenu>
      <AccountStartDialog now={progress} name={nameOf(progress?.account ?? null)} />
      {note && <StartNoteDialog note={note} onClose={() => setNote(null)} />}
    </>
  );
}

/** What the store holds for the account shown, and when it was synced — and
 *  the one place a sync is started by hand (it was a
 *  badge on the Optimizer page and a row in the account menu). A click reads
 *  the whole account again; while that runs, the end glyph is a spinner. */
function SyncChip({ row, live }: { row: StoreAccountRow | undefined; live: boolean }) {
  const t = useT();
  const { online, sync, syncing } = useApp();
  // Re-taken after each midnight and whenever a sync lands (the chip is keyed
  // on it below), so "today" is never a stale clock on a header that stays up
  // for hours.
  const nowMs = useDayNowMs();
  const synced = !!row && row.last_sync_ms > 0 && (row.artifacts > 0 || row.champions > 0);
  const time = row ? whenLabel(t, row.last_sync_ms, nowMs).short : "";
  // The counts wear the nav rail's own icons for the two pages they fill, so
  // the pill stays short; the hover says the same in words. A sync changes
  // nothing but the end glyph (a spinner), so the pill never changes width.
  const label: ReactNode =
    synced || syncing ? (
      <PillCounts
        items={[
          { icon: <GroupsRounded fontSize="inherit" />, value: row?.champions ?? NO_VALUE },
          { icon: <CheckroomRounded fontSize="inherit" />, value: row?.artifacts ?? NO_VALUE },
        ]}
        tail={time}
      />
    ) : (
      t("account.notSynced")
    );
  return (
    <StatusAction
      data-testid="sync-chip"
      name={t("account.syncName")}
      text={label}
      color={synced ? "success" : "default"}
      glyph={<RefreshRounded fontSize="inherit" />}
      busy={syncing}
      // A sync reads the account IN GAME; the pill shows the one VIEWED. While
      // they differ a click would update an account the pill does not show.
      disabled={!online || !live}
      onClick={() => void sync()}
      tip={
        !online ? (
          t("account.syncNeedsGame")
        ) : !live ? (
          t("account.syncOtherAccount")
        ) : synced && row ? (
          <Stack component="span">
            <span>
              {t("account.syncTip", {
                champions: row.champions,
                pieces: row.artifacts,
                time,
              })}
            </span>
            <WhenTip ms={row.last_sync_ms} />
          </Stack>
        ) : (
          t("account.syncTipEmpty")
        )
      }
    />
  );
}

/** `SyncChip` re-mounted per sync, so its clock is taken fresh each time. */
function SyncChipForView() {
  const { accounts, viewAccount, liveAccount } = useApp();
  const row = accounts.find((a) => a.account_id === viewAccount);
  // No account read yet (first start, or offline) counts as live: the sync is
  // what reads it.
  const live = viewAccount == null || liveAccount == null || liveAccount === viewAccount;
  return <SyncChip key={row?.last_sync_ms ?? 0} row={row} live={live} />;
}

function StatusHeader({
  page,
  onNavigate,
  masthead,
  onAbout,
  homeRef,
  onMastheadEnter,
  onMastheadLeave,
  phone,
}: {
  page: Page;
  onNavigate: (p: Page) => void;
  /** Carry the app name in the left corner — true while the nav is
   *  auto-hidden, since the name is the hover target that brings it back and
   *  there is no masthead left to hold it. */
  masthead: boolean;
  onAbout: () => void;
  /** Passed straight to the name it holds — see `MastheadButton`. */
  homeRef?: RefObject<HTMLButtonElement | null>;
  onMastheadEnter?: () => void;
  onMastheadLeave?: () => void;
  /** The status in one icon's popover. */
  phone?: boolean;
}) {
  const { health, sfcFeed, bridgePaused, setBridgePaused, creatorPaused, setCreatorPaused } =
    useApp();
  const version = useAppVersion();
  const t = useT();
  const state = health?.state ?? "probing";
  // There is something to park only while the feed is actually ON: still
  // being probed, or switched off in Settings, and the switch has no exchange
  // to hold. Asked ONCE — the disabled state, the dot and the tip all turn on
  // the same fact, and three spellings of it would be three chances to part.
  const creatorParkable = sfcFeed != null && sfcFeed.enabled;
  const nav = NAV.find((n) => n.page === page);
  const title = nav ? t(nav.label) : "";
  const { barRef, titleRef, pillsRef, short: pillsShort } = usePillsFit(phone, title);
  const pills = (
    <>
      <UpdateSlot onOpen={() => onNavigate("home")} />
      <FarmSlot />
      {/* Another game's port: the read shown was the game's before. */}
      <SyncProgressSlot key={health?.state === "online" ? health.port : undefined} />
      <RoutineSlot />
      <OptimizerSlot />
      {/* The creator's feed is a LIVE connection like the bridge beside it, so
          it reports where the app reports connections rather than on a
          settings card. A fixed slot like its
          neighbours: it renders as soon as the probe lands and never
          mounts/unmounts afterwards, so the cluster cannot shift. */}
      {/* A feed switched OFF in Settings is a choice, not a fault: it reads
          neutral and says so. Only a feed that was SUPPOSED to be listening
          and is not counts as an error worth a red badge. */}
      {/* PRESSING either one parks what it reports.
          The creator's switch holds this app's side of the exchange — an
          inbound selection is dropped instead of adopted — and deliberately
          leaves the socket Rust serves standing: closing and rebinding a port
          on every press is how a port gets lost to something else meanwhile.
          A feed that is OFF in Settings has nothing to park, so the switch
          is disabled there and the tip points at Settings instead — the
          off/checking readings lead the tip for that reason, ahead of a park
          that may still be standing from before the feed went off. */}
      <StatusSwitch
        name={t("status.creator")}
        icon={<SellRounded fontSize="inherit" />}
        paused={creatorPaused && creatorParkable}
        disabled={!creatorParkable}
        onToggle={() => setCreatorPaused(!creatorPaused)}
        color={creatorParkable ? (sfcFeed?.listening ? "success" : "error") : "default"}
        // The states the switch CANNOT act on lead, so a disabled pill never
        // offers a press: a park left standing from before the feed was
        // switched off would otherwise read "click to resume" on a control
        // that no longer answers.
        tip={
          sfcFeed == null
            ? t("status.creatorChecking")
            : !sfcFeed.enabled
              ? t("status.creatorOff", { page: t("nav.settings") })
              : creatorPaused
                ? t("status.creatorPaused")
                : sfcFeed.listening
                  ? t("status.creatorFeeding", { endpoint: sfcFeed.endpoint })
                  : // The feed follows the setting live, so "on but not listening"
                    // has one cause left: the port could not be bound.
                    t("status.creatorPortTaken", { port: sfcFeed.port, page: t("nav.settings") })
        }
      />
      {/* The bridge's switch parks EVERY read of the game — health, resources
          and the live sync alike. Anything less would not free the game up,
          which is the only reason to press it. */}
      <StatusSwitch
        name={t("status.bridge")}
        icon={<SensorsRounded fontSize="inherit" />}
        paused={bridgePaused}
        onToggle={() => setBridgePaused(!bridgePaused)}
        color={state === "online" ? "success" : state === "offline" ? "error" : "default"}
        tip={
          bridgePaused
            ? t("status.bridgePaused")
            : health?.state === "online"
              ? t("status.bridgeConnected", {
                  scene: health.scene || t("status.bridgeInGameMid"),
                })
              : state === "offline"
                ? t("status.bridgeOffline")
                : t("status.bridgeProbing")
        }
      />
      <SyncChipForView />
      <AccountButton />
    </>
  );
  return (
    <Stack
      ref={barRef}
      direction="row"
      spacing={1}
      sx={{
        alignItems: "center",
        // Same height as the sidebar masthead beside it — one rule across
        // the window (CONTROLS.nav.headerH is the shared decision).
        height: CONTROLS.nav.headerH,
        flexShrink: 0,
        px: CONTROLS.pad.page,
        ...EDGE_BOTTOM,
        bgcolor: "background.paper",
      }}
    >
      {/* The app bar speaks the SAME gold-caps voice as every section title
— it is the page's one heading, so it must
          not be a third typographic voice of its own. */}
      {/* The app name takes the corner the nav's masthead left empty, and is
          the hover target that flies the nav back in — so the window is never
          without a way to reach the pages, and the corner it lives in is the
          same corner it lived in before. */}
      {masthead && (
        <MastheadButton
          onAbout={onAbout}
          homeRef={homeRef}
          version={version}
          t={t}
          onMouseEnter={onMastheadEnter}
          onMouseLeave={onMastheadLeave}
        />
      )}
      {/* `data-view`: the page whose body is on screen — the body follows the
          nav deferred (`Shell`), so a spec waits on this, not on the click. */}
      <Stack
        ref={titleRef}
        direction="row"
        data-view={page}
        sx={{ flex: "1 0 auto", alignItems: "center" }}
      >
        <SectionTitle>
          {title}
          {nav?.tip != null && nav.manual == null && <InfoTip tip={nav.tip(t)} />}
        </SectionTitle>
        {/* One icon per title: a page with a manual shows its hover on the "?". */}
        {nav?.manual != null && <ManualButton manual={nav.manual} detail={nav.tip?.(t)} />}
      </Stack>
      {/* Status cluster: runner, optimizer, creator, bridge and account sit
          TOGETHER at the right edge in one badge language — the runner used to float in
          the middle of the bar in a style of its own. */}
      {/* On a phone the whole cluster sits
          behind ONE picture — the account, its dot the game's connection. */}
      {phone ? (
        <IconPopover
          label={t("status.label")}
          icon={
            <Badge
              variant="dot"
              color={state === "online" ? "success" : state === "offline" ? "error" : "default"}
            >
              <AccountCircleRounded />
            </Badge>
          }
        >
          {pills}
        </IconPopover>
      ) : (
        <PillsCompactContext value={pillsShort}>
          <Stack ref={pillsRef} direction="row" spacing={1} sx={{ alignItems: "center" }}>
            {pills}
          </Stack>
        </PillsCompactContext>
      )}
    </Stack>
  );
}

/**
 * Whether the header's pills have to drop their words: only when, with
 * words, they would not fit beside the page title. Measured, not tied to a
 * window width — a short title leaves them room a long one does not. Their
 * width with words is noted while they show them, so going back to words is
 * judged on the free space the title leaves, never by trying and failing.
 * `phone` has no pills to measure, and a page's new title (`title`) need not
 * resize the box it stands in: either one starts the measuring anew.
 */
function usePillsFit(phone: boolean | undefined, title: string) {
  const barRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const pillsRef = useRef<HTMLDivElement>(null);
  const [short, setShort] = useState(false);
  const fullWRef = useRef(0);
  useLayoutEffect(() => {
    const bar = barRef.current;
    const titleBox = titleRef.current;
    const pills = pillsRef.current;
    if (!bar || !titleBox || !pills) return;
    const judge = () => {
      if (!short) {
        fullWRef.current = pills.offsetWidth;
        if (bar.scrollWidth > bar.clientWidth + 0.5) setShort(true);
        return;
      }
      // The title grows into whatever is free; its words are all it needs.
      const needs = [...titleBox.children].reduce((w, c) => w + (c as HTMLElement).offsetWidth, 0);
      const free = titleBox.offsetWidth - needs;
      if (free >= fullWRef.current - pills.offsetWidth) setShort(false);
    };
    judge();
    const ro = new ResizeObserver(judge);
    ro.observe(bar);
    ro.observe(pills);
    ro.observe(titleBox);
    return () => ro.disconnect();
  }, [short, phone, title]);
  return { barRef, titleRef, pillsRef, short };
}

/** The four pages a phone's bottom bar keeps; the rest are under More. */
const PHONE_PAGES: Page[] = ["home", "battle", "teams", "farm"];

/** A phone's bottom navigation bar, and More as a sheet of the
 *  nav's own rows. */
function PhoneNav({ page, onNavigate }: { page: Page; onNavigate: (p: Page) => void }) {
  const { config } = useApp();
  const t = useT();
  const [more, setMore] = useState(false);
  const entries = navFor(config);
  const kept = entries.filter((e) => PHONE_PAGES.includes(e.page));
  const value = PHONE_PAGES.includes(page) ? page : "more";
  return (
    <>
      <BottomNavigation
        component="nav"
        showLabels
        value={value}
        onChange={(_, v: Page | "more") => (v === "more" ? setMore(true) : onNavigate(v))}
        sx={{
          flexShrink: 0,
          height: CONTROLS.layout.bottomNavH,
          ...EDGE_TOP,
          bgcolor: "background.paper",
          "& .MuiBottomNavigationAction-root": { minWidth: CONTROLS.layout.bottomNavItemMinW },
        }}
      >
        {kept.map((e) => (
          <BottomNavigationAction key={e.page} value={e.page} label={t(e.label)} icon={e.icon} />
        ))}
        <BottomNavigationAction
          value="more"
          label={t("common.more")}
          icon={<MenuRounded fontSize="small" />}
        />
      </BottomNavigation>
      <Sheet anchor="bottom" open={more} onClose={() => setMore(false)} heading={t("common.more")}>
        <List dense disablePadding>
          {entries.map((e) => (
            <NavRow
              key={e.page}
              selected={page === e.page}
              icon={e.icon}
              label={t(e.label)}
              onClick={() => {
                setMore(false);
                onNavigate(e.page);
              }}
            />
          ))}
        </List>
      </Sheet>
    </>
  );
}

function Shell() {
  const { config, mirrorOn } = useApp();
  const [page, setPage] = useState<Page>("home");
  // Turning an optional page off while standing on it leaves the app showing
  // a screen its own sidebar no longer offers — and, for the sellfile
  // creator, the switch that undoes it is one page away on Settings. Read the
  // fallback during render rather than correcting it in an effect: there is
  // no frame where the retired page is still painted.
  const visible = OPTIONAL_PAGES[page]?.(config) ?? true;
  const shown = visible ? page : "settings";
  // The page BODY follows the nav at low priority: the rail lights the new
  // entry at once, and a page that takes a while to build is built in the
  // background — a click on another entry meanwhile drops that build and
  // starts its own, instead of waiting behind it.
  const view = useDeferredValue(shown);
  // Has the creator been opened this session? It stays mounted afterwards
  // (see the render below), so this latches on and only the Settings switch
  // clears it — turning the page OFF must really tear the frame down, not
  // leave someone else's app running invisibly.
  const sfcEnabled = OPTIONAL_PAGES.sfc?.(config) ?? true;
  const [sfcOpened, setSfcOpened] = useState(false);
  const [takeOver, takeOverAnswered] = useTakeOver(config != null);
  const [about, setAbout] = useAboutOnItsOwn(takeOver !== false || !isMainWindow());
  // The search the box opens on (an agent's About search), and a count that
  // builds the box afresh for each such opening — `find` and `openOn` are
  // read once, so a box already up would otherwise keep its old search.
  const [aboutFind, setAboutFind] = useState({ find: "", n: 0 });
  const openAbout = (tab: AboutTab, find: string) => {
    setAboutFind((was) => ({ find, n: was.n + 1 }));
    setAbout(tab);
  };
  // Where the About box flies to. Only ONE of the two app names is mounted at
  // a time — the sidebar's while the nav stands, the app bar's while it hides
  // — so this always holds whichever one the reader can actually see.
  const aboutHomeRef = useRef<HTMLButtonElement | null>(null);
  if (shown === "sfc" && !sfcOpened) setSfcOpened(true);
  // Warming the creator up: build its frame at start rather than on the first
  // visit, so it has dialled the feed and taken its gear before anyone looks
  // at it. It rides the SAME latch a visit sets, which is what keeps this to
  // one code path — the frame is built hidden either way, and the page
  // (`shown`, then `view`) alone decides what is on screen, so this never
  // navigates. Config is null until
  // it settles, and `sfcEnabled` gates it: a creator the sidebar does not
  // offer has no page to warm.
  if (sfcEnabled && config?.sfc.autostart && !sfcOpened) setSfcOpened(true);
  if (sfcOpened && !sfcEnabled) setSfcOpened(false);
  // Does the nav get out of the way on THIS page? "creator" is the page that
  // earns it first — a whole second app in a frame, which wants every pixel
  // of width the 180px column was spending on itself. Which page that answer
  // names lives in `AUTOHIDE_PAGE`, not in a literal here.
  const shape = useWindowShape();
  // The page's gaps, held to what fits now (`watchPageEnds`).
  useEffect(() => watchPageEnds(), []);
  // The phone class makes every control a touch target (`TOUCH_ATTR`, theme).
  useEffect(() => {
    document.documentElement.toggleAttribute(TOUCH_ATTR, shape.phone);
  }, [shape.phone]);
  const hides = navHides(config?.nav.autohide ?? "never", shown) && !shape.rail && !shape.phone;
  const navHover = useNavHover(hides);
  // The agent door: an MCP client or the chat window driving this window.
  useAgentHost(setPage, openAbout);
  useAccountTitle();
  // The palette good and bad are told apart by: an attribute the theme's
  // CSS-variable overrides key on, so every page follows without a rebuild.
  const colorBlind = config?.appearance.color_blind ?? "normal";
  useEffect(() => {
    document.documentElement.setAttribute(COLOR_BLIND_ATTR, colorBlind);
  }, [colorBlind]);
  // The theme: the table in theme.ts moves MUI's scheme, and every colour in
  // the app follows its variables. Settings applies a pick at once too; this
  // is what puts the saved one on at start and after another window saves.
  const applyTheme = useApplyTheme();
  const themeId = config?.appearance.theme;
  useEffect(() => {
    if (themeId) applyTheme(themeId);
  }, [themeId, applyTheme]);
  // The clock and the number format: every time and figure is written again.
  const { setFormats } = useI18n();
  const clock = config?.appearance.clock;
  const numbers = config?.appearance.numbers;
  useEffect(() => {
    if (clock && numbers) setFormats({ clock, numbers });
  }, [clock, numbers, setFormats]);
  return (
    <Stack direction="row" sx={{ height: "100%", position: "relative" }}>
      {/* Hidden, the nav leaves the row entirely and comes back as an overlay
          (see `Sidebar`): the page keeps the full width whether or not the
          pointer is near, so nothing reflows as it flies in. */}
      <Profiler id="nav" onRender={renderTimed}>
        {!shape.phone && (
          <Sidebar
            rail={shape.rail}
            page={shown}
            onNavigate={(p) => {
              navHover.close();
              setPage(p);
            }}
            onAbout={() => openAbout("about", "")}
            homeRef={aboutHomeRef}
            floating={hides}
            open={!hides || navHover.open}
            onMouseEnter={navHover.enter}
            onMouseLeave={navHover.leave}
          />
        )}
      </Profiler>
      <Stack sx={{ flex: 1, minWidth: 0, height: "100%" }}>
        <Profiler id="header" onRender={renderTimed}>
          <StatusHeader
            page={view}
            onNavigate={setPage}
            masthead={hides}
            phone={shape.phone}
            onAbout={() => openAbout("about", "")}
            homeRef={aboutHomeRef}
            onMastheadEnter={navHover.enter}
            onMastheadLeave={navHover.leave}
          />
        </Profiler>
        <Profiler id="page" onRender={renderTimed}>
          {/* No reserved gutter: a board scrolls in its OWN inner viewports,
            so this box does not scroll there, and a stable gutter here only
            parked 10px of dead space beside each page's real scrollbar. A
            flow page does scroll here (Home and Routine at the default
            1100×750, the Shard Tracker whose altars do not fit, every page
            on a phone), and its cards narrow by the bar when it starts to. */}
          <Box
            // The page's own area, for the UX survey's measures.
            data-page-body=""
            sx={{
              flex: 1,
              minHeight: 0,
              overflow: "auto",
              // THE PAGE'S GAPS (`docs/ui-rules.md`): the same gap under
              // the page as above it. A scroll box at the page's foot reaches
              // into it and keeps it inside instead (`--rm-end`,
              // `SCROLL_END`), so its bar still runs to the edge.
              p: CONTROLS.pad.page,
              // Its top padding stays painted while it scrolls: a card head
              // pinned at the padding's edge never shows rows above it
              // (`docs/ui-rules.md`, "The head stays"). A page's head band
              // covers the same strip.
              "&::before": {
                content: '""',
                display: "block",
                position: "sticky",
                top: (t: Theme) => `calc(-1 * var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)}))`,
                height: (t: Theme) => `var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)})`,
                mt: (t: Theme) => `calc(-1 * var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)}))`,
                zIndex: 3,
                bgcolor: "background.default",
              },
              "--rm-end": (t: Theme) => t.spacing(CONTROLS.pad.page),
              pb: "var(--rm-end)",
              // So does a page as tall as what it holds, so the gap alone
              // never makes it scroll; while it scrolls, its end keeps the
              // gap inside (`rmPageEnd`).
              "& > *": { mb: "calc(-1 * var(--rm-end))" },
              animation: "rmPageEnd linear both",
              animationTimeline: "scroll(self)",
              // Named, for a box that spills past the page (`PAGE_END`).
              scrollTimelineName: PAGE_TIMELINE,
              [`&[${SCROLL_FITS}]`]: { animation: "none" },
              // A phone's page starts close under the header (`TAB_BAND`
              // reads the same top), and ends at the same distance.
              ...(shape.narrow && {
                "--rm-page-top": `${CONTROLS.layout.phonePageTop}px`,
                "--rm-end": `${CONTROLS.layout.phonePageTop}px`,
                pt: `${CONTROLS.layout.phonePageTop}px`,
              }),
              // A phone's page runs to its bottom bar: its own rule.
              ...(shape.phone && {
                px: `${CONTROLS.layout.phonePageX}px`,
                "--rm-end": "0px",
              }),
            }}
          >
            {/* Every champion face on every page: one card, one menu. */}
            <ChampFacesProvider page={view} onNavigate={setPage}>
              {view === "home" && <HomePage />}
              {view === "battle" && <BattlePage onNavigate={setPage} />}
              {view === "routine" && <RoutinePage onNavigate={setPage} />}
              {view === "farm" && <FarmPage />}
              {view === "summons" && <SummonsPage />}
              {view === "arena" && <ArenaPage onNavigate={setPage} />}
              {view === "champions" && <ChampionsPage onNavigate={setPage} />}
              {/* The Gear screen unmounts like every other page — EXCEPT while
              Mirror is on. Mirror's read loop, debounce and driver live in
              that screen, so unmounting it stops the game following: a
              selection made in the creator (the very reason to leave the
              screen) reached the app and then sat there until the user
              navigated back. While the toggle is
              on the screen stays mounted and hidden, exactly as the creator
              frame beside it does, and goes on ticking the game from any
              page. Off Mirror nothing changes, so a user who never turns it
              on pays nothing for it. It stays mounted under the creator
              too: the nav rail shows its Mirror switch and selection there. */}
              {(view === "gear" || view === "sfc" || mirrorOn) && (
                <GearPage hidden={view !== "gear"} />
              )}
              {view === "optimizer" && <OptimizerPage />}
              {view === "index" && <IndexPage />}
              {view === "relics" && <RelicsPage />}
              {view === "places" && <PlacesPage />}
              {view === "teams" && <TeamsPage onNavigate={setPage} />}
              {/* The creator STAYS MOUNTED once opened, hidden rather than
              unmounted. It is a whole second app in an
              iframe: unmounting tears down its WebSocket, drops the gear it
              synced, and throws away rules in progress — so a glance at the
              Gear screen and back would cost the user their work. Every other
              page is ours and cheap to rebuild from the store; this one is
              not. Still mounted LAZILY, so a session that never opens it pays
              nothing. */}
              {/* A reset is the one gesture that DELIBERATELY breaks the rule
              above, and it has to: the creator's launch parameters (account,
              feed port, the name it calls us, simple mode) live in the very
              storage a reset clears, so it must come back on a freshly built
              launch URL rather than reloading a stripped one. `frameKey` is
              what forces that — a new key is a new element, so React builds a
              new frame instead of reusing the old one. Safe because the
              backend has sealed the creator's keys before this returns; see
              SellfileCreatorPage. `open` lets Settings do it from a page
              away, since a creator never opened has no frame to clear. */}
              <SfcResetProvider open={() => setSfcOpened(true)}>
                {(frameKey) => (
                  <>
                    {sfcOpened && <SellfileCreatorPage key={frameKey} hidden={view !== "sfc"} />}
                    {view === "settings" && <SettingsPage />}
                  </>
                )}
              </SfcResetProvider>
            </ChampFacesProvider>
          </Box>
        </Profiler>
        {shape.phone && <PhoneNav page={shown} onNavigate={setPage} />}
      </Stack>
      {/* Mounted only while open: it parses two shipped docs, and a session
          that never asks should not pay for that. It holds itself on screen
          for the length of its closing flight and reports back when it has
          landed — unmounting it on the click would cut the flight off before
          its first frame. */}
      <UpdateKeeper />
      <BusyKeeper />
      {takeOver && <TakeOverDialog onAnswered={takeOverAnswered} />}
      {about != null && (
        <AboutDialog
          key={aboutFind.n}
          openOn={about}
          find={aboutFind.find}
          homeRef={aboutHomeRef}
          onClosed={() => setAbout(null)}
        />
      )}
    </Stack>
  );
}

export default function App() {
  return (
    <AppProvider>
      <RoutineProvider>
        {/* The farm run: beside the routine, one for the app. */}
        <FarmRunProvider>
          {/* The arena log, read once for every screen and face that shows it. */}
          <ArenaLogProvider>
            {/* The routines: one copy for the header's pill and every page. */}
            <RoutinesProvider>
              {/* The one confirmation dialog every destructive gesture asks through. */}
              <ConfirmProvider>
                {/* Files dropped anywhere on the window land here, whatever screen is
              open — inside ConfirmProvider because a recognised file asks the
              same question its equivalent button would. */}
                <DropZone>
                  <Shell />
                </DropZone>
              </ConfirmProvider>
            </RoutinesProvider>
          </ArenaLogProvider>
        </FarmRunProvider>
      </RoutineProvider>
    </AppProvider>
  );
}
