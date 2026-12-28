// The QUEUE's card — lives in the Optimizer page's run rail, in the same
// Card language as everything beside it. Singles and teams in ONE ordered list:
// drag to reorder, tick in or out of the next run, re-run, equip, delete,
// the running row marked as such. Every row is a LINK: a single (or a team
// member) opens that champion's Results; a team header opens its Team setup.
// Searches keep running while the user works elsewhere.
//
// IT IS A QUEUE, and the card's whole job is to show that.
// What comes after what is the fact the user acts on: entries
// are searched top-down and each one gets first pick of what the ones above
// it did not take, so an entry's PLACE decides who wins a contested piece.
// The LIST ORDER is how that is said. Drag is how the user changes it.
//
// THE REDESIGN ("too small and polluted"). A row used
// to carry eight controls in a 188px lane — grip, mark, ↻, ⏭, reserve, remove,
// fold, link — and the ⏭ went inert the moment a row had run, so a finished
// team could not be left out of the next run. Now:
//
//   · THE TICK ("runs next time") on every entry and every member, live in
//     every state. It is a FLAG beside the state (`skipped`), not a state, so
//     a done row unticked keeps its result and its held gear and is simply
//     passed over by Play and Restart.
//   · ONE FACTS LINE beside the state mark — "4 held", "1 of 2 · Athel" —
//     and the state itself only as the mark, never as a word.
//   · EQUIP is the row's commit: the hanger glyph, opening the app's one
//     preview → confirm dialog with the row's winning build(s).
//   · The rest of the verbs (run again from here, reserve / run free,
//     remove) sit beside it as glyphs — the 300px rail has the room.
//   · A team header shows no averaged gain — a mean of unrelated builds said
//     nothing. Gains stay per champion.
//   · The rail is 300px (`CONTROLS.runRail`).
//
// A NAME IS ONE LINE, ELLIPSED. A champion or a team
// name is user text of any length; it shrinks (`minWidth: 0`, `noWrap`) and
// the facts beside it — the gain, the tick, the presses — never move or
// wrap. Nothing in this card may grow to a second line because of a name.
//
// THE CARD'S SHAPE HOLDS STILL. Exactly TWO shapes:
//
//   LEAN   — the queue is empty or fully settled: the transport, the message
//            line, the list.
//   ACTIVE — the queue has started and has not settled (running, paused, or
//            stopped part-way): the same, with the LIVE BLOCK between the
//            transport and the list, every one of its lines reserved.
//
// Inside a frame nothing appears or disappears — Equip stays in its place and
// reads inert until there is something to put on; a member row is the same
// height whatever its state. The one growth left is a team unfolding its
// members when it starts to run, which is content the user came for.
//
// THE DRAFT (Optimizer rework): the subject on the Optimizer's own
// screen waits as the LAST row, dimmed and dashed, with its members unfolded —
// ▶ runs it with the rest and keeps it, the Run card's Keep in queue keeps it
// without running. It is the page's, not the queue's: a prop, never stored, so
// no reload brings a stale one back. A kept entry that IS the subject is lit
// with the selected tint instead, and has no draft.
//
// ONE TRANSPORT, FOUR SLOTS, ALWAYS DRAWN: Play/Pause · Stop · Finish ·
// Restart. A slot whose moment has not come is INERT, NOT ABSENT — it keeps
// its place, is painted quiet, and its hover says what the state is. ▶ NEVER
// RESETS and ↻ ALWAYS DOES; Restart asks first when there are held results
// to lose. A row's own ↻ (in its ⋯) re-runs THAT entry and everything after
// it in place.
//
// ONE STATE VOCABULARY. `StateMark` draws every state wherever a state is
// shown — team members, entry rows, the live block's subject line. A still
// glyph for every state that is a fact, motion for the one that is a verb,
// colour only on verdicts, the word in the hover and for a screen reader.
//
// NOTHING in this card is ever DISABLED. A press
// whose moment has passed answers with what the state IS: the hover says it
// in both directions. Keep it
// that way when adding a control — reach for an inert press with a reason,
// never `disabled`.

import { fixed, grouped } from "../i18n/locale";
import { ChampFace } from "../champFaceParts";
import { memberSource } from "../faceCard";
import { Fragment, memo, type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import type { SxProps, Theme } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useDroppable,
  useSensors,
  type DragEndEvent,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import AutorenewRounded from "@mui/icons-material/AutorenewRounded";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import HourglassEmptyRounded from "@mui/icons-material/HourglassEmptyRounded";
import DragIndicatorRounded from "@mui/icons-material/DragIndicatorRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import ExpandLessRounded from "@mui/icons-material/ExpandLessRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import LowPriorityRounded from "@mui/icons-material/LowPriorityRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import ReplayRounded from "@mui/icons-material/ReplayRounded";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import SkipNextRounded from "@mui/icons-material/SkipNextRounded";
import StopRounded from "@mui/icons-material/StopRounded";
import type { HeroOf } from "../teamFight";
import { avatarFrame, ChampAvatar, ChampName } from "../rosterPicker";
import {
  VerbMenu,
  BinIcon,
  Card,
  ColorDot,
  CountBadge,
  Explainer,
  FRAMED,
  IconLabel,
  InfoTip,
  MeasuredHover,
  RerunFromMark,
  MenuRow,
  moveRows,
  MoreButton,
  RowMenu,
  rowMenuProps,
  type MenuAt,
  allRows,
  foldRows,
  useConfirm,
  useControlMenus,
  TipList,
  TruncatedText,
  useCutText,
  DragGhost,
  DropBin,
  clockLabel,
  markName,
  nameMarks,
  plainName,
} from "../components";
import { EquipPlanDialog, type EquipSaveToTeam, type EquipTarget } from "../equipPlan";
import { BOARD_AUTOSCROLL, isBin, SORTABLE_COLLISION, lockedSensors, railModifiers } from "../dnd";
import { CONTROLS, GOLD_LIT, NO_VALUE, TABULAR } from "../theme";
import { tNodes, useT, type TranslateFn } from "../i18n";
import { manualMark } from "../pageManual";
import { uiMsgFromError } from "../api";
import { useAppOptional } from "../state";
import {
  BREATHE_ANIMATION,
  BREATHE_KEYFRAMES,
  REDUCED_MOTION,
  TURNING_SX,
  runningEdge,
} from "../motion";
import {
  champDisplayShortName,
  pieceIndex,
  rosterRowOf,
  teamEditable,
  teamHoldsGear,
  withRecordedGear,
  type AccountData,
  type Tags,
  type Team,
  type Teams,
} from "./model";
import {
  builderOf,
  builtAboveMarkLabel,
  flatRows,
  flatSlotKey,
  groupRuns,
  isFlat,
  moveFlat,
  setFlat,
  clearFinishedFree,
  clearQueue,
  equipPiecesOf,
  groupEquipTargets,
  memberKeepsWorn,
  memberSkipped,
  subjectAside,
  reservesGear,
  clearGroup,
  groupName,
  entriesOf,
  moveGroup,
  removeGroup,
  moveEntry,
  moveEntryToNewGroup,
  noteParams,
  outcomeGainLabel,
  pauseQueue,
  queueSession,
  removeEntry,
  rerunAlone,
  rerunFrom,
  rerunMemberFrom,
  queueWithDraft,
  rerunScope,
  restartQueue,
  searchWatch,
  setAllMembersSkipped,
  setAllSkipped,
  setMemberSkipped,
  setSkipped,
  skipCurrent,
  SOLO,
  startQueue,
  stopQueueNow,
  toggleSearchPause,
  useQueueEpoch,
  type GroupId,
  type OptimizerQueue,
  type QueueCtx,
  type QueueEntry,
  type QueueState,
  type RerunMode,
  type RerunScope,
  queuePlanOf,
  queueMemberIds,
} from "./queue";
import {
  STAGE_COUNT,
  StageTip,
  fmtRate,
  gainValue,
  phaseStage,
  searchElapsedMs,
} from "./liveReadout";
import { MenuIcon } from "../menuIcons";

/** Takes an entry out of the queue — its bin glyph and the drop-to-delete
 *  bar alike. The running one asks first, and stops the run. */
async function removeQueued(
  entryId: string,
  live: boolean,
  ctx: QueueCtx,
  confirm: ReturnType<typeof useConfirm>,
  t: TranslateFn,
): Promise<void> {
  if (
    live &&
    !(await confirm({
      title: t("queue.removeRunningTitle"),
      detail: t("queue.removeRunningDetail"),
      action: t("common.remove"),
    }))
  )
    return;
  if (live) stopQueueNow();
  // The page's own remove moves its subject on (`QueueCtx.removeRow`).
  if (ctx.removeRow) ctx.removeRow(entryId);
  else removeEntry(entryId);
}

export type QueueSession = typeof queueSession;
export type SearchWatch = typeof searchWatch;

/** A champion row's state glyph: ONE rule for a team member and a flat row,
 *  so flattening a group never changes what her mark says (a stopped search reads "stopped" in both). Order matters: what
 *  is happening now first, then why she sits out, then her recorded state. */
export function memberMark(p: {
  live: boolean;
  paused: boolean;
  stopped: boolean;
  builtAbove: boolean;
  notRun: boolean;
  aside: boolean;
  keepsWorn: boolean;
  recorded: QueueState | undefined;
}): MarkState {
  if (p.live) return p.paused ? "paused" : "live";
  if (p.stopped) return "stopped";
  if (p.builtAbove) return "builtAbove";
  if (p.notRun) return "notRun";
  if (p.aside && (p.recorded == null || p.recorded === "waiting")) return "aside";
  if (p.keepsWorn) return "keepsWorn";
  return p.recorded ?? "waiting";
}

/** Every state a state mark can show. The queue's own four, plus those
 *  the rail derives at render: `notRun` (a member who joined after the entry
 *  ran), `paused` (the live subject while its search is parked), `stopped`
 *  (a subject a Stop dropped, or a team part-way through with nothing
 *  running) `aside` (an unticked row that has not run), `builtAbove` and
 *  `keepsWorn` (why a member sits out). None is a
 *  `QueueState` — the queue module's model is untouched; these are readings
 *  of it. */
export type MarkState =
  QueueState | "notRun" | "paused" | "stopped" | "aside" | "builtAbove" | "keepsWorn";

/** A STATE, as a mark rather than a word (ONE mark for
 *  every subject).
 *
 *  LIVE SPINS. It is the one state that is a verb — something is happening
 *  to this subject right now — and motion is what separates "is running"
 *  from "has run" without a second colour. The rest are still: an hourglass
 *  for its turn to come, a tick for done, a warning for failed, a skip for
 *  set aside, the pause bars for parked, the stop square for stopped. Colour
 *  backs the verdicts (done, failed) and the two attention states (aside,
 *  stopped) and is deliberately absent from the ones that are neither.
 *
 *  Every one carries its word in a hover, so nothing is LOST by the swap —
 *  it moves from being read a hundred times to being available once. */
function StateMark({
  state,
  label,
  detail,
  aim = null,
}: {
  state: MarkState;
  label?: string;
  /** A sentence under the name — the hover title is a NAME, never one. */
  detail?: string;
  /** A rerun press is aimed and touches this row: its mark takes the state
   *  glyph's place, in the same box, and gives it back when the press is left. */
  aim?: AimMark;
}) {
  const t = useT();
  const size = CONTROLS.queueRail.markSize;
  const mark = {
    // A member the team gained AFTER this entry ran:
    // the entry is done, she has no result, and the reason is not that she
    // is waiting her turn — nothing is running — but that the team moved
    // under the result. Same glyph as waiting, the word says which.
    notRun: {
      label: t("queue.markNotRun"),
      icon: <HourglassEmptyRounded sx={{ fontSize: size, color: "warning.main" }} />,
    },
    live: {
      label: t("queue.markLive"),
      icon: <AutorenewRounded sx={{ fontSize: size, color: "info.main", ...TURNING_SX }} />,
    },
    // Parked: the live colour, no motion — the same subject, held still.
    paused: {
      label: t("queue.markPaused", { resume: t("queue.resume") }),
      icon: <PauseRounded sx={{ fontSize: size, color: "info.main" }} />,
    },
    // Stopped wears the transport's own ■, so the row and the press that
    // put it there agree on the glyph.
    stopped: {
      label: t("queue.markStopped", { play: t("queue.play") }),
      icon: <StopRounded sx={{ fontSize: size, color: "warning.main" }} />,
    },
    waiting: {
      label: t("queue.markWaiting"),
      icon: <HourglassEmptyRounded sx={{ fontSize: size, color: "text.disabled" }} />,
    },
    done: {
      label: t("queue.markDone"),
      icon: <CheckCircleRounded sx={{ fontSize: size, color: "success.main" }} />,
    },
    failed: {
      label: t("queue.markFailed"),
      icon: <ErrorOutlineRounded sx={{ fontSize: size, color: "error.main" }} />,
    },
    aside: {
      label: t("queue.markAside"),
      icon: <SkipNextRounded sx={{ fontSize: size, color: "warning.main" }} />,
    },
    // BUILT ABOVE: an earlier reserving entry builds this champion, so this
    // entry passes them over. Not a verdict and not a warning — nothing is
    // wrong — so it wears no colour. Its word names the builder, which only
    // the caller knows, so it always arrives as `label`.
    builtAbove: {
      label: label ?? "",
      detail: t("queue.markBuiltAboveDetail"),
      icon: <ArrowUpwardRounded sx={{ fontSize: size, color: "text.secondary" }} />,
    },
    // A team member with no stat weighted: she does not search and keeps
    // what she wears. The hanger is the Results tab's worn-build glyph.
    keepsWorn: {
      label: t("queue.markKeepsWorn"),
      detail: t("queue.markKeepsWornDetail"),
      icon: <CheckroomRounded sx={{ fontSize: size, color: "text.secondary" }} />,
    },
  }[state] as { label: string; icon: React.ReactNode; detail?: string };
  if (aim === "keeps") {
    mark.label = t("queue.markKeepsBuild");
    mark.detail = t("queue.markKeepsBuildDetail");
    mark.icon = <LockRounded sx={{ fontSize: size, color: GOLD_LIT }} />;
  } else if (aim === "runs") {
    mark.label = t("queue.markRunsAgain");
    mark.detail = t("queue.markRunsAgainDetail");
    mark.icon = <ReplayRounded sx={{ fontSize: size, color: "info.main" }} />;
  }
  const said = aim ? mark.label : (label ?? mark.label);
  return (
    <IconLabel label={said} detail={aim ? mark.detail : (detail ?? mark.detail)}>
      {/* The word still reaches a screen reader, which reads none of the
          colour or the motion above. */}
      <Box sx={{ display: "flex" }} role="img" aria-label={plainName(said)}>
        {mark.icon}
      </Box>
    </IconLabel>
  );
}

/** The GAIN, in a lane of its own. A number that must be
 *  read exactly never shares an ellipsis with prose: it never shrinks, and
 *  the direction is in the colour so the eye can walk the list without
 *  reading a single one of them. The lane is RESERVED (`gainW`) whether or
 *  not there is a gain, so a member finishing with a number moves nothing.
 *  `lead` (a flat row's "+N" copies badge) sits in the same lane, left of the
 *  number and right up against the row's icons, so it never takes width
 *  from the name. */
function GainMark({ gain, lead }: { gain: string | null; lead?: ReactNode }) {
  // The role is chosen between two LITERALS rather than computed into the
  // prop: the theme still owns each look, which is what check:ui is about.
  const sx = { flexShrink: 0, textAlign: "right", ...TABULAR } as const;
  return (
    <Stack
      direction="row"
      spacing={0.5}
      sx={{
        minWidth: CONTROLS.queueRail.gainW,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "flex-end",
      }}
    >
      {lead}
      {gain == null ? null : gain.startsWith("-") ? (
        <TruncatedText variant="bad" sx={sx} text={gain} />
      ) : (
        <TruncatedText variant="good" sx={sx} text={gain} />
      )}
    </Stack>
  );
}

/** THE TICK — in or out of the next run. One
 *  control for an entry and for a member; the hover says what the press
 *  will do, the aria name is the fact it states. */
function RunTick({
  on,
  onChange,
  t,
}: {
  on: boolean;
  /** `all` = the app's "all of them" gesture (Ctrl/⌘-click or right-click):
   *  every sibling tick — every entry, or every member of this team — takes
   *  this one's new state. */
  onChange: (on: boolean, all: boolean) => void;
  t: TranslateFn;
}) {
  const label = on ? t("queue.tickOn") : t("queue.tickOff");
  const ctl = useControlMenus();
  return (
    <>
      {ctl.menu}
      <IconLabel label={label} detail={t("gesture.doAll")}>
        <Checkbox
          checked={on}
          // React drives a checkbox's change off its click, so the native
          // event carries the modifier keys.
          onChange={(e) => {
            const m = e.nativeEvent as MouseEvent;
            onChange(e.target.checked, m.ctrlKey || m.metaKey);
          }}
          // Its right-click offers this tick or all of them.
          {...ctl.bind(
            label,
            allRows(t, (all) => onChange(!on, all)),
          )}
          sx={{ p: CONTROLS.queueRail.tickPad }}
          {...manualMark("manual.opt.queue.tickMid")}
          slotProps={{ input: { "aria-label": t("queue.runsNext") } }}
        />
      </IconLabel>
    </>
  );
}

// `ranCountOf` lived here once: how many of a team's members had
// run, for the row's "0 of 5". That reading is the LIVE BLOCK's now — it
// names its subject and her place in the team while the search runs — so the
// row stopped repeating it, and the last caller went with it.

/** A team entry that is WAITING with members already run: stopped part-way,
 *  or interrupted by an app restart. Nothing is running, and Play would pick
 *  it up where it stands. */
function isPartialTeam(entry: QueueEntry): boolean {
  return (
    entry.kind === "team" &&
    entry.state === "waiting" &&
    Object.values(entry.members).some((s) => s === "done" || s === "failed")
  );
}

/** What a row's Equip would put on: per champion, the build she holds — else
 *  her run's top build (`equipPiecesOf`). Every member of a team. Empty when
 *  nothing has finished. */
function equipTargetsOf(entry: QueueEntry, memberIds: number[], data: AccountData): EquipTarget[] {
  const heroIds = entry.kind === "single" ? [entry.heroId] : memberIds;
  return heroIds.flatMap((heroId) => {
    const pieces = equipPiecesOf(entry, heroId, data.runs.get(heroId)?.builds, data.teams);
    return pieces.length > 0 ? [{ heroId, pieceIds: pieces }] : [];
  });
}

/** The SHRINK half alone, for a wrapper that must give way without clamping
 *  any text itself — the name button, whose `Typography` child owns both the
 *  clamp and the hover that unrolls it. Spreading the whole `NAME_SX` here
 *  claimed "this element cuts text" of one that cuts none. */
const NAME_SHRINK_SX = { minWidth: 0, flex: 1 } as const;

/** A one-line text that SHRINKS: the name of an entry or a member. `flex: 1`
 *  and a zero min-width are what let it ellipse instead of pushing what sits
 *  beside it; nothing here may ever wrap. */
const NAME_SX = {
  ...NAME_SHRINK_SX,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

type EntryRowProps = {
  entry: QueueEntry;
  data: AccountData;
  heroOf: HeroOf;
  ctx: QueueCtx;
  onEditTeam: (teamId: string) => void;
  /** A row is a link: open this champion's Results tab. `teamId` is the team
   *  whose run the row belongs to, so the page shows her in the setup she is
   *  actually being searched under — null for a free single. */
  /** Show this champion on the page — her team with her. `results` = the
   *  DOUBLE-click: open her Results tab as well. A single click switches
   *  the champion and nothing else: the tab and the
   *  scroll stay where they are. */
  onShowResults: (heroId: number, teamId: string | null, results: boolean) => void;
  /** The row's commit: put its winning build(s) on. */
  onEquip: (entryId: string) => void;
  /** Are this team's members shown? Owned by the CARD, not the row — the
   *  ctrl/right-click gesture below acts on every team at once, which a row
   *  holding its own boolean could not do. */
  membersOpen: boolean;
  /** `all` = apply this row's new state to every team in the queue. */
  onToggleMembers: (all: boolean) => void;
  onMoveMember: MoveMember;
  /** The card's own `session` and `watch`. */
  session: QueueSession;
  watch: SearchWatch;
  /** The draft row: a normal entry with only a dashed border. Its grip is
   *  live (a drop keeps it, then moves it); every press that acts on it keeps
   *  it first (`kept`), and its bin is inert. */
  draft?: boolean;
  /** The kept entry the page's subject is: lit. */
  selected?: boolean;
};

/**
 * A queue row, sortable. THE SHELL holds `useSortable`, which re-renders on
 * every pointer move of any drag in the queue; the row itself is memoized
 * below it and never re-renders for a move (a team
 * of 300 with its members open made each move redraw 300 rows — seconds a
 * move on a real account). The transform rides on the shell's box.
 */
function EntryRow(props: EntryRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.entry.id,
  });
  // The grip's attributes WITHOUT the ones a drag flips (`aria-pressed`): a
  // new object at the drag's start re-rendered the row's whole body once —
  // all 300 members of an open team.
  const { role, tabIndex } = attributes;
  const grip = useMemo(
    () =>
      ({
        role,
        tabIndex,
        "aria-roledescription": attributes["aria-roledescription"],
        "aria-describedby": attributes["aria-describedby"],
      }) as DraggableAttributes,
    [role, tabIndex, attributes],
  );
  return (
    <Box
      ref={setNodeRef}
      sx={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
      }}
    >
      <EntryRowBody {...props} attributes={grip} listeners={listeners} />
    </Box>
  );
}

const EntryRowBody = memo(function EntryRowBody({
  entry,
  data,
  heroOf,
  ctx,
  onEditTeam,
  onShowResults,
  onEquip,
  membersOpen,
  onToggleMembers,
  onMoveMember,
  session,
  watch,
  draft = false,
  selected = false,
  attributes,
  listeners,
}: EntryRowProps & {
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
}) {
  const t = useT();
  const membersMenu = useControlMenus();
  const confirm = useConfirm();
  const memberSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: CONTROLS.dragThreshold } }),
  );
  const live = session.current?.entryId === entry.id;
  const stopped = session.stopped?.entryId === entry.id;
  /** The entry a press acts on. A draft is not in the queue yet, so a press on
   *  it KEEPS it first (it turns into a real entry, at its place, with the
   *  normal border) and then acts on what it became. Null: nothing kept. */
  const kept = (): QueueEntry | null => {
    if (!draft) return entry;
    const id = ctx.keepDraft?.();
    return id ? (session.queue.entries.find((e) => e.id === id) ?? null) : null;
  };
  /** Which re-run press is under the pointer, shared by every row (a press
   *  marks rows of OTHER teams too), and what it would touch. */
  const aim = useRerunAim();
  const scope = useMemo(
    () =>
      aim
        ? rerunScope(aim.entryId, aim.heroId, aim.mode, aim.teams ?? data.teams, aim.draft)
        : null,
    // The queue is mutable session state; `session` changes on every epoch.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
    [aim, data.teams, session],
  );
  const aimOf = (heroId: number): AimMark => aimMarkOf(scope, entry.id, heroId);
  // An UNTICKED entry is the only dimmed one: it is the row the user took out
  // of the next run, so it should read as set aside. A `done` row is the
  // result the queue exists to produce and reads at full strength.
  const quiet = entry.skipped;

  // SHORT names in the rail: the team entries beside a champion already read
  // as a short label, and the full name ("Hierophant Lazarius") would spend
  // the lane on a title the portrait carries.
  const heroName = shortNamer(data, heroOf, t);

  const team = entry.kind === "team" ? (data.teams.teams[entry.teamId] ?? null) : null;
  const plan = queuePlanOf(team);
  const memberIds = queueMemberIds(team);
  const place = team?.battle.place ?? null;
  /** Members who score nothing and keep what they wear — resolved once per
   *  change of the entry, its plan or the account, not on every watch tick:
   *  each answer clones and merges a member's whole settings.
   *  ponytail: keyed on `data`, so a seed-only edit to a member's OWN
   *  settings (a team holding no copy of hers) shows on the next account
   *  change; key on a settings revision if that ever matters. */
  const keepsWornIds = useMemo(
    () =>
      entry.kind === "team" && plan
        ? new Set(
            plan.members
              .filter((m) => memberKeepsWorn(ctx, entry, m.heroId, plan, place))
              .map((m) => m.heroId),
          )
        : new Set<number>(),
    // `data` is what `ctx.data()` answers: a new account snapshot re-resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
    [ctx, entry, plan, place, data],
  );
  const singleChamp =
    entry.kind === "single" ? data.champions.find((c) => c.id === entry.heroId) : undefined;

  /** BUILT ABOVE: who builds a champion of this entry when it is not this
   *  entry — an earlier reserving one. A single built
   *  above has nothing to run and is passed over; a member sits the team's
   *  run out. Read from the order on every render, never stored. */
  const builderFor = (heroId: number) => builderOf(entry, heroId, session.queue, data.teams);
  const singleBuilder = entry.kind === "single" ? builderFor(entry.heroId) : null;
  const builderLabel = (by: QueueEntry) => builtAboveMarkLabel(by, data.teams, heroName, t);
  /** A team whose every member is built above runs nothing: its header says
   *  so (mark, hover and facts) instead of reading like a row with no news. */
  const teamBuilder =
    entry.kind === "team" && memberIds.length > 0 && memberIds.every((id) => builderFor(id))
      ? builderFor(memberIds[0])
      : null;

  /** THE ROW'S STATE, in the one vocabulary. Live and stopped are read off
   *  the session (the queue's own `state` says `waiting` for both), a team
   *  part-way through reads as stopped even with no stop on record (an app
   *  restart loses the record, not the members' results), and an unticked
   *  row that has not run reads as set aside. */
  const partial = isPartialTeam(entry);
  const rowMark: MarkState = live
    ? watch.paused
      ? "paused"
      : "live"
    : stopped || partial
      ? "stopped"
      : entry.skipped && entry.state === "waiting"
        ? "aside"
        : (singleBuilder ?? teamBuilder) && entry.state === "waiting"
          ? "builtAbove"
          : entry.state;

  const reservedOf = (key: string) => session.queue.reserved[key]?.length ?? 0;
  /** Everything this entry holds — what removing it would release. */
  const entryHeld =
    entry.kind === "team"
      ? memberIds.reduce((sum, heroId) => sum + reservedOf(`${entry.id}:${heroId}`), 0)
      : reservedOf(entry.id);
  /** Members a FINISHED team entry never ran — they joined after it did. */
  const notRunCount =
    entry.kind === "team" && entry.state === "done"
      ? memberIds.filter(
          (id) => entry.members[String(id)] == null && !memberSkipped(entry, id) && !builderFor(id),
        ).length
      : 0;

  /** THE FACTS LINE beside the state mark: what is not said by the mark or
   *  the name — what the row holds, and the members it never ran.
   *  `·`-joined the way the runner's own labels are; each part a whole
   *  reading of its own. The STATE itself is never written here:
   *  the mark carries it, and its hover carries the word. */
  //
  // NOT the member progress, and NOT the member under search.
  // Both are the LIVE BLOCK's, which names its subject and its
  // place in the team while the search runs — a row that repeated them said
  // "0 of 5 · Siegfrund" beside a block already saying it.
  //
  // NOT the word "reserving" either: the calculator
  // MARK on the row is exactly that statement, so the word was the glyph
  // said twice — and it filled the line on every reserving row that had not
  // run yet, which is most of a fresh queue.
  //
  // What is left is what only the ROW knows, and only once it knows it: how
  // much it holds from the rest of the queue, and the members it never ran.
  const facts = [
    teamBuilder ? t("queue.allBuiltAbove") : null,
    entryHeld > 0 ? t("queue.held", { n: entryHeld }) : null,
    notRunCount > 0 ? t("queue.notRunCount", { count: notRunCount }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  /** ↻ in the menu: run again from here. Live when there is something to run
   *  again — a result, a failure, a part-way team, a stopped or a running
   *  search (which starts it over) — inert on a row that has not had its
   *  turn, where there is nothing to repeat. */
  const rerunnable =
    draft || live || stopped || partial || entry.state === "done" || entry.state === "failed";

  const targets = equipTargetsOf(entry, memberIds, data);
  const equippable = targets.length > 0 && !live;

  /** The row's NAME, named once: it is both what the line shows and what the
   *  hover unrolls when the rail is too narrow to show it whole. */
  const entryName =
    entry.kind === "team" ? (team?.name ?? t("queue.deletedTeam")) : heroName(entry.heroId);

  return (
    <Box
      {...{ [RAIL_ATTR]: "" }}
      {...(draft ? { "data-queue-draft": "" } : null)}
      sx={{
        ...FRAMED,
        position: "relative",
        bgcolor: selected ? "action.selected" : "transparent",
        ...(draft ? { borderStyle: "dashed" } : null),
        // THE RUNNING ENTRY, said as a travelling edge rather than a fill:
        // a tinted background is how this app spells
        // SELECTED everywhere else, and the subject on screen and the entry
        // being searched are routinely not the same one.
        ...(live ? runningEdge() : {}),
      }}
    >
      {/* LINE 1 — the tick, the dot or portrait, the NAME (the link), then
          a single's gain, a team's fold, and the grip. The name is the only
          thing here that shrinks. */}
      <Stack
        direction="row"
        spacing={0.5}
        sx={{
          alignItems: "center",
          pl: CONTROLS.pad.tight,
          pr: CONTROLS.pad.tight,
          pt: CONTROLS.pad.tight,
          minHeight: CONTROLS.queueRail.rowLine,
        }}
      >
        <Box sx={{ display: "flex" }}>
          <RunTick
            on={!entry.skipped}
            onChange={(on, all) => {
              if (all) setAllSkipped(!on, data);
              else {
                const e = kept();
                if (e) setSkipped(e.id, !on, data);
              }
            }}
            t={t}
          />
        </Box>
        {entry.kind === "team" ? (
          <ColorDot color={team?.color ?? undefined} />
        ) : (
          singleChamp && (
            // A single belongs to no team: her current state.
            <ChampFace
              champ={singleChamp}
              name={rosterRowOf(singleChamp, heroOf).name ?? ""}
              source={{ k: "copy", heroId: singleChamp.id }}
            >
              <ChampAvatar
                champ={rosterRowOf(singleChamp, heroOf)}
                size={CONTROLS.queueRail.avatar}
              />
            </ChampFace>
          )
        )}
        <ButtonBase
          onClick={() =>
            entry.kind === "team"
              ? onEditTeam(entry.teamId)
              : onShowResults(entry.heroId, null, false)
          }
          onDoubleClick={() => {
            if (entry.kind === "single") onShowResults(entry.heroId, null, true);
          }}
          sx={{
            ...NAME_SHRINK_SX,
            display: "flex",
            justifyContent: "flex-start",
            textAlign: "left",
            borderRadius: CONTROLS.badgeRadius,
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          {/* A user-named team is exactly the text that cannot be guessed
              from its first few letters, so the cut name unrolls on hover —
              only while it IS cut, which on a wide rail is never.

              The RENDER-PROP form: the row's shape is read by a spec that
              asks the button for its first `p, span` and measures whether
              that is cut. A wrapper span — even a boxless one — becomes that
              first match and answers 0, so the ref rides the Typography
              that already carries the clamp. */}
          <MeasuredHover label={entryName}>
            {(ref) => (
              <Typography
                ref={ref}
                variant="body"
                noWrap
                sx={{
                  ...NAME_SX,
                  fontWeight: 600,
                  fontStyle: quiet ? "italic" : undefined,
                  opacity: quiet ? CONTROLS.queueRail.quietOpacity : 1,
                }}
              >
                {entryName}
              </Typography>
            )}
          </MeasuredHover>
        </ButtonBase>
        {entry.kind === "single" && entry.state === "done" && (
          <GainMark gain={outcomeGainLabel(entry.outcome)} />
        )}
        {entry.kind === "team" && membersMenu.menu}
        {entry.kind === "team" && (
          <IconLabel label={membersOpen ? t("queue.hideMembersHint") : t("queue.showMembersHint")}>
            {/* CTRL/⌘-click applies this row's new state to EVERY team in
                the queue — the app's one folding gesture; the right-click
                menu offers both. */}
            <IconButton
              onClick={(e) => onToggleMembers(e.ctrlKey || e.metaKey)}
              {...membersMenu.bind(
                membersOpen ? t("queue.hideMembers") : t("queue.showMembers"),
                foldRows(t, membersOpen, onToggleMembers),
              )}
              aria-label={membersOpen ? t("queue.hideMembers") : t("queue.showMembers")}
            >
              {membersOpen ? (
                <ExpandLessRounded fontSize="small" />
              ) : (
                <ExpandMoreRounded fontSize="small" />
              )}
            </IconButton>
          </IconLabel>
        )}
        {/* Drag = move. */}
        <Box
          {...attributes}
          {...listeners}
          sx={{
            display: "flex",
            color: "text.disabled",
            cursor: "grab",
            touchAction: "none",
          }}
          aria-label={t("queue.reorder")}
        >
          <DragIndicatorRounded fontSize="small" />
        </Box>
      </Stack>
      {/* LINE 2 — the state mark and the facts, then the row's presses:
          run again from here, a single's reserve toggle, equip, remove. All
          glyphs, all always drawn (no menu — the rail
          is wide enough to show them); a press whose moment has not come is
          inert and says why in its hover. The facts shrink; the presses
          never move. */}
      <Stack
        direction="row"
        spacing={0.25}
        sx={{
          alignItems: "center",
          pl: CONTROLS.queueRail.statusIndent,
          pr: CONTROLS.pad.tight,
          pb: CONTROLS.pad.tight,
          minHeight: CONTROLS.queueRail.rowLine,
        }}
      >
        <StateMark
          state={rowMark}
          label={
            rowMark === "builtAbove" && (singleBuilder ?? teamBuilder)
              ? builderLabel((singleBuilder ?? teamBuilder)!)
              : undefined
          }
          detail={
            rowMark === "aside" && reservesGear(entry) ? t("queue.markAsideKeeps") : undefined
          }
          // A folded team stands for its members; an open one leaves the
          // marks to their rows.
          aim={
            entry.kind === "single"
              ? aimOf(entry.heroId)
              : membersOpen
                ? null
                : aimMarkOfAny(scope, entry.id, memberIds)
          }
        />
        <MeasuredHover label={facts}>
          {(ref) => (
            <Typography ref={ref} variant="hint" noWrap sx={NAME_SX}>
              {facts}
            </Typography>
          )}
        </MeasuredHover>
        <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
          {/* THE RERUN PRESSES — the glyphs, the marks they light on the rows
            they touch and the columns they keep are `RerunPresses`'s. A
            team's champions have both on their member rows, so its header
            carries only "from here" (this entry and everything below).
            Never asks; each is inert while the queue runs or has nothing
            to repeat. */}
          <RerunPresses
            entryId={entry.id}
            heroId={entry.kind === "single" ? entry.heroId : null}
            alone={entry.kind === "single"}
            fromInert={rerunnable ? null : t("queue.rerunHereInert")}
            aloneInert={session.running ? t("queue.rerunAloneInert") : null}
            onAlone={() => {
              const e = kept();
              if (e && e.kind === "single") rerunAlone(e.id, e.heroId, ctx);
            }}
            onFrom={() => {
              const e = kept();
              if (e) rerunFrom(e.id, ctx);
            }}
            data={data}
            heroName={heroName}
            draft={draft ? entry : null}
          />
          {/* EQUIP — the row's commit, as a glyph: the
            Gear page's own hanger, so "put this gear on" wears the mark the
            app already uses for gear. Inert, not absent, until the row has
            a winner to put on. */}
          <IconLabel
            label={entry.kind === "team" ? t("queue.equipTeamHint") : t("queue.equipHint")}
            detail={equippable ? undefined : t("queue.equipInert")}
          >
            <IconButton
              onClick={() => {
                if (equippable) onEquip(entry.id);
              }}
              aria-label={entry.kind === "team" ? t("queue.equipTeam") : t("queue.equip")}
            >
              <CheckroomRounded
                fontSize="small"
                sx={equippable ? { color: "primary.main" } : { color: "text.disabled" }}
              />
            </IconButton>
          </IconLabel>
          {/* For a reserving entry that has finished, removing it and releasing
            its gear are ONE act — the row IS the hold. */}
          <IconLabel
            label={entryHeld > 0 ? t("queue.removeFrees", { n: entryHeld }) : t("common.remove")}
          >
            <IconButton
              aria-label={t("common.remove")}
              onClick={() => void removeQueued(entry.id, live, ctx, confirm, t)}
            >
              <BinIcon fontSize="small" />
            </IconButton>
          </IconLabel>
        </Stack>
      </Stack>
      {entry.kind === "team" && membersOpen && plan && (
        // A member drags by her name: the running
        // order is the team's own, so it changes here as on the team bar.
        // Not while her team runs, and never on a locked team.
        <DndContext
          sensors={lockedSensors(memberSensors, live || !teamEditable(team))}
          collisionDetection={closestCenter}
          modifiers={railModifiers}
          onDragEnd={(e) => {
            if (e.over != null && e.active.id !== e.over.id) {
              // A stored team is moved in place, draft or not; the unsaved
              // scratch only has an id once it is kept.
              const stored = ctx.data()?.teams.teams[entry.teamId] != null;
              const k = draft && !stored ? kept() : entry;
              const teamId = k?.kind === "team" ? k.teamId : null;
              if (teamId != null) onMoveMember(teamId, Number(e.active.id), Number(e.over.id));
            }
          }}
        >
          <SortableContext items={memberIds} strategy={verticalListSortingStrategy}>
            <Stack sx={{ pb: CONTROLS.pad.tight }}>
              {plan.members.map((m) => {
                const recorded = entry.members[String(m.heroId)];
                const aside = memberSkipped(entry, m.heroId);
                const memberBuilder = builderFor(m.heroId);
                const s = recorded ?? "waiting";
                // No recorded state on a FINISHED entry = she joined after it
                // ran; the mark says so rather than "waiting its turn".
                const notRun =
                  recorded == null && entry.state === "done" && !aside && memberBuilder == null;
                const memberLive = live && session.current?.heroId === m.heroId;
                const keepsWorn =
                  !aside && memberBuilder == null && !notRun && keepsWornIds.has(m.heroId);
                const champ = data.champions.find((c) => c.id === m.heroId);
                const mark = memberMark({
                  live: memberLive,
                  paused: watch.paused,
                  stopped:
                    session.stopped?.entryId === entry.id && session.stopped.heroId === m.heroId,
                  builtAbove: memberBuilder != null,
                  notRun,
                  aside,
                  keepsWorn,
                  recorded,
                });
                return (
                  <SortableMemberRow
                    key={m.heroId}
                    id={m.heroId}
                    sx={{
                      alignItems: "center",
                      // The old indent is the number's gutter plus one gap.
                      pl: 0,
                      pr: CONTROLS.pad.tight,
                      // A member row's HEIGHT never moves:
                      // every state draws into the same reserved
                      // height, and the gain lane is reserved whether or not
                      // there is a gain.
                      minHeight: CONTROLS.queueRail.memberRowHeight,
                      // Only a member who sits the run out is dimmed — unticked,
                      // or built above. A finished member is the whole point
                      // of the run and reads at full strength.
                      opacity: aside || memberBuilder ? CONTROLS.queueRail.quietOpacity : 1,
                    }}
                  >
                    {(grab) => (
                      <>
                        {/* Her place in the run order — the order the team runs
                            in, which dragging her name changes. It sits in the
                            gutter the member indent used to leave empty, so the
                            tick, the face and the name keep their places. */}
                        <Typography variant="hint" sx={PLACE_NUM_SX}>
                          {plan.members.indexOf(m) + 1}
                        </Typography>
                        <Box sx={{ display: "flex" }}>
                          <RunTick
                            on={!aside}
                            onChange={(on, all) => {
                              const e = kept();
                              if (!e) return;
                              if (all) setAllMembersSkipped(e.id, memberIds, !on, data);
                              else setMemberSkipped(e.id, m.heroId, !on, data);
                            }}
                            t={t}
                          />
                        </Box>
                        {champ && (
                          <ChampFace
                            champ={champ}
                            name={rosterRowOf(champ, heroOf).name ?? ""}
                            source={memberSource(team, champ)}
                          >
                            <ChampAvatar
                              champ={rosterRowOf(champ, heroOf)}
                              size={CONTROLS.queueRail.memberAvatar}
                            />
                          </ChampFace>
                        )}
                        {/* HER TEAM comes with her: the
                    settings the run uses are the TEAM's copy of her. */}
                        <ButtonBase
                          {...grab}
                          onClick={() => onShowResults(m.heroId, entry.teamId, false)}
                          onDoubleClick={() => onShowResults(m.heroId, entry.teamId, true)}
                          sx={{
                            ...NAME_SHRINK_SX,
                            display: "flex",
                            justifyContent: "flex-start",
                            textAlign: "left",
                            borderRadius: CONTROLS.badgeRadius,
                            "&:hover": { bgcolor: "action.hover" },
                          }}
                        >
                          <MeasuredHover label={heroName(m.heroId)}>
                            {(ref) => (
                              <Typography
                                ref={ref}
                                variant="hint"
                                noWrap
                                sx={{
                                  ...NAME_SX,
                                  color: "text.primary",
                                  fontStyle: aside ? "italic" : undefined,
                                }}
                              >
                                {heroName(m.heroId)}
                              </Typography>
                            )}
                          </MeasuredHover>
                        </ButtonBase>
                        <GainMark
                          gain={
                            s === "done" ? outcomeGainLabel(entry.outcomes[String(m.heroId)]) : null
                          }
                        />
                        <StateMark
                          state={mark}
                          label={memberBuilder ? builderLabel(memberBuilder) : undefined}
                          detail={mark === "aside" ? t("queue.markAsideKeeps") : undefined}
                          aim={aimOf(m.heroId)}
                        />
                        <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
                          <RerunPresses
                            entryId={entry.id}
                            heroId={m.heroId}
                            alone
                            fromInert={session.running ? t("queue.rerunAloneInert") : null}
                            aloneInert={session.running ? t("queue.rerunAloneInert") : null}
                            onAlone={() => {
                              const e = kept();
                              if (e) rerunAlone(e.id, m.heroId, ctx);
                            }}
                            onFrom={() => {
                              const e = kept();
                              if (e) rerunMemberFrom(e.id, m.heroId, ctx);
                            }}
                            data={data}
                            heroName={heroName}
                            draft={draft ? entry : null}
                          />
                        </Stack>
                      </>
                    )}
                  </SortableMemberRow>
                );
              })}
            </Stack>
          </SortableContext>
        </DndContext>
      )}
    </Box>
  );
});

type MoveMember = (teamId: string, heroId: number, toHeroId: number) => void;

/** A team member's row in the queue, sortable within its team. The row is
 *  the drop target; the drag starts only where `children` spread `grab` —
 *  her name, the press that already selects her. The travel threshold keeps
 *  a click a click, so no handle is needed. */
function SortableMemberRow({
  id,
  sx,
  place,
  children,
}: {
  id: number | string;
  /** A flat group's row number, for a spec and the eye. */
  place?: number;
  sx: SxProps<Theme>;
  children: (grab: DraggableSyntheticListeners) => ReactNode;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <Stack
      ref={setNodeRef}
      {...(place != null ? { "data-queue-flat-row": place } : null)}
      direction="row"
      spacing={0.5}
      sx={[
        {
          transform: CSS.Transform.toString(transform),
          transition,
          zIndex: isDragging ? 1 : undefined,
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {children(listeners)}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// THE RERUN PRESSES
// ---------------------------------------------------------------------------

/** The press under the pointer (or focus), shared by every row: a press
 *  marks the rows of OTHER teams too, so no single entry can hold it. */
type RerunAim = {
  entryId: string;
  heroId: number | null;
  mode: RerunMode;
  /** The press is on the page's draft: its scope is read as if it were kept
   *  (`rerunScope`), with the draft's own teams. */
  draft?: QueueEntry;
  teams?: Teams;
} | null;
let rerunAim: RerunAim = null;
const rerunAimListeners = new Set<() => void>();
function setRerunAim(next: RerunAim) {
  rerunAim = next;
  for (const l of rerunAimListeners) l();
}
/** Leaving a press clears the aim only if it is still THAT press's — the
 *  pointer moving between two presses fires enter before leave. */
function clearRerunAim(of: NonNullable<RerunAim>) {
  if (
    rerunAim &&
    rerunAim.entryId === of.entryId &&
    rerunAim.heroId === of.heroId &&
    rerunAim.mode === of.mode
  )
    setRerunAim(null);
}
function useRerunAim(): RerunAim {
  return useSyncExternalStore(
    (l) => {
      rerunAimListeners.add(l);
      return () => rerunAimListeners.delete(l);
    },
    () => rerunAim,
  );
}

/** What a row shows while a rerun press is aimed: a padlock where the build
 *  stays, a ↻ where the champion runs again, nothing where it is untouched. */
type AimMark = "keeps" | "runs" | null;
function aimMarkOf(scope: RerunScope | null, entryId: string, heroId: number): AimMark {
  if (!scope) return null;
  if (scope.runs.some((s) => s.entryId === entryId && s.heroId === heroId)) return "runs";
  if (scope.keeps.some((s) => s.entryId === entryId && s.heroId === heroId)) return "keeps";
  return null;
}
/** A FOLDED team's header stands for its members: ↻ if any runs again, else a
 *  padlock if any keeps its build. */
function aimMarkOfAny(scope: RerunScope | null, entryId: string, heroIds: number[]): AimMark {
  const marks = heroIds.map((h) => aimMarkOf(scope, entryId, h));
  return marks.includes("runs") ? "runs" : marks.includes("keeps") ? "keeps" : null;
}

/** The names a hover lists: at most three champions, then the rest counted.
 *  Counted by CHAMPION — one held in two entries is one name. */
const NAMES_SHOWN = 3;
/** Marks an entry's frame: a rerun press's plate stands left of it. */
const RAIL_ATTR = "data-queue-entry";
/** On a group block: which one it is, for a spec and for the eye. */
const GROUP_ATTR = "data-queue-group";
/** The champions in question, each with her face and her name, a few shown. */
function nameParts(
  subjects: { heroId: number }[],
  data: AccountData,
  heroName: (id: number) => string,
): { names: ReactNode; more: number } | null {
  const ids = [...new Set(subjects.map((s) => s.heroId))];
  if (ids.length === 0) return null;
  return {
    names: ids.slice(0, NAMES_SHOWN).flatMap((id, i) => {
      const champ = data.champions.find((c) => c.id === id);
      const one = champ ? (
        <ChampName key={id} face={{ id, typeId: champ.typeId, name: heroName(id) }} />
      ) : (
        <Fragment key={id}>{nameMarks(markName(heroName(id)))}</Fragment>
      );
      return i ? [", ", one] : [one];
    }),
    more: ids.length - NAMES_SHOWN,
  };
}

/** The sentences under a press's name: what it does, who runs again, whose
 *  gear stays, and (for "only this one") how many pieces she may search. Built
 *  when the plate opens, from the same `rerunScope` the rows are marked by. */
function RerunDetail({
  entryId,
  heroId,
  mode,
  data,
  heroName,
  draft,
}: {
  entryId: string;
  heroId: number | null;
  mode: RerunMode;
  data: AccountData;
  heroName: (id: number) => string;
  draft?: QueueEntry | null;
}) {
  const t = useT();
  const scope = rerunScope(entryId, heroId, mode, data.teams, draft);
  const keeps = nameParts(scope.keeps, data, heroName);
  const runs = nameParts(scope.runs, data, heroName);
  return (
    <Stack>
      <div>{t(mode === "alone" ? "queue.rerunAloneHint" : "queue.rerunHereHint")}</div>
      {mode === "from" && runs && (
        <div>
          {runs.more > 0
            ? tNodes(t, "queue.runsNamesMore", { more: runs.more }, { names: runs.names })
            : tNodes(t, "queue.runsNames", {}, { names: runs.names })}
        </div>
      )}
      <div>
        {!keeps
          ? t("queue.keepsNobody")
          : keeps.more === 1 - NAMES_SHOWN
            ? tNodes(t, "queue.keepsOne", {}, { name: keeps.names })
            : keeps.more > 0
              ? tNodes(t, "queue.keepsNamesMore", { more: keeps.more }, { names: keeps.names })
              : tNodes(t, "queue.keepsNames", {}, { names: keeps.names })}
      </div>
      {mode === "alone" && (
        <div>
          {t("queue.piecesToSearch", {
            n: Math.max(0, data.pieces.length - scope.heldPieces),
          })}
        </div>
      )}
    </Stack>
  );
}

/** One press of the pair. A glyph, never disabled: the hover says what it
 *  does, or why it is inert. Aiming it (pointer or keyboard focus) lights
 *  the rows it touches. */
function RerunPress({
  label,
  detail,
  inert,
  onPress,
  aim,
  glyph,
}: {
  label: string;
  detail: ReactNode;
  inert: boolean;
  onPress: () => void;
  aim: NonNullable<RerunAim>;
  glyph: ReactNode;
}) {
  return (
    // Beside the rail, not over it: the plate must not cover the rows the
    // press marks.
    <IconLabel label={label} detail={detail} placement="left" leftOf={`[${RAIL_ATTR}]`}>
      <IconButton
        onClick={() => {
          if (!inert) onPress();
        }}
        onPointerEnter={() => setRerunAim(aim)}
        onPointerLeave={() => clearRerunAim(aim)}
        onFocus={() => setRerunAim(aim)}
        onBlur={() => clearRerunAim(aim)}
        aria-label={plainName(label)}
      >
        {glyph}
      </IconButton>
    </IconLabel>
  );
}

/** THE PAIR on a row (optimizer rework): ↻ "Run only this one" and
 *  ↻⤓ "Run again from here", right-aligned, in this order, on a member row, a
 *  single and (from-here only) a team's header — every one the same size and
 *  baseline as the equip glyph beside it.
 *
 *  While ANY press is aimed, each row it touches swaps its state glyph (same
 *  box) for a gold padlock (keeps its build) or a cyan ↻ (runs again) — see
 *  `StateMark`'s `aim` — so pointing at a press moves nothing.
 *
 *  `heroId` null = the entry's own press (a header's). */
function RerunPresses({
  entryId,
  heroId,
  alone,
  fromInert,
  aloneInert,
  onAlone,
  onFrom,
  data,
  heroName,
  draft,
}: {
  entryId: string;
  heroId: number | null;
  alone: boolean;
  /** The row is the page's draft: the hover and the marks say what the press
   *  does once it is kept. */
  draft?: QueueEntry | null;
  /** Why a press is inert, or null when it works. */
  fromInert: string | null;
  aloneInert: string | null;
  onAlone: () => void;
  onFrom: () => void;
  data: AccountData;
  heroName: (id: number) => string;
}) {
  const t = useT();
  const glyphSx = (inert: string | null) => ({ color: inert ? "text.disabled" : "text.primary" });
  const aimOn = (mode: RerunMode) => ({
    entryId,
    heroId,
    mode,
    ...(draft ? { draft, teams: data.teams } : null),
  });
  return (
    <>
      {alone && (
        <RerunPress
          label={t("queue.rerunAlone")}
          detail={
            aloneInert ?? (
              <RerunDetail
                entryId={entryId}
                heroId={heroId}
                mode="alone"
                data={data}
                heroName={heroName}
                draft={draft}
              />
            )
          }
          inert={aloneInert != null}
          onPress={onAlone}
          aim={aimOn("alone")}
          glyph={<ReplayRounded fontSize="small" sx={glyphSx(aloneInert)} />}
        />
      )}
      <RerunPress
        label={t("queue.rerunHere")}
        detail={
          fromInert ?? (
            <RerunDetail
              entryId={entryId}
              heroId={heroId}
              mode="from"
              data={data}
              heroName={heroName}
              draft={draft}
            />
          )
        }
        inert={fromInert != null}
        onPress={onFrom}
        aim={aimOn("from")}
        glyph={<RerunFromMark fontSize="small" sx={glyphSx(fromInert)} />}
      />
    </>
  );
}

/** One slot of the transport: an icon-only press that is never disabled.
 *  `inert` paints it quiet and lets the hover carry the reason; the press
 *  itself still answers (with nothing), which is this card's rule. */
function TransportSlot({
  label,
  detail,
  ariaLabel,
  inert,
  color,
  go,
  breathe,
  onClick,
  children,
}: {
  label: string;
  detail?: string;
  ariaLabel: string;
  inert?: boolean;
  color?: "error" | "success";
  /** The card's GO (▶, filled) or its running Stop (red, filled).
   *  An inert slot stays outlined either way. */
  go?: "primary" | "destructive";
  breathe?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <IconLabel fullWidth label={label} detail={detail}>
      <Button
        fullWidth
        variant={inert ? undefined : go}
        aria-label={ariaLabel}
        color={inert || go ? undefined : color}
        onClick={onClick}
        sx={{
          // Four in one lane: the theme's button min-width would push the
          // row wider than the rail.
          minWidth: 0,
          ...(inert ? { color: "text.disabled", borderColor: "divider" } : null),
          ...(breathe
            ? {
                animation: BREATHE_ANIMATION,
                ...BREATHE_KEYFRAMES,
                [REDUCED_MOTION]: { animation: "none" },
              }
            : null),
        }}
      >
        {children}
      </Button>
    </IconLabel>
  );
}

/** A hint-role sentence that is shown only if it fits whole on its line: an
 *  idle block's "Runs …" is a courtesy, never worth a cut text. It keeps its
 *  box either way, so nothing moves. */
function FitOrDrop({ text }: { text: string }) {
  // Measured by the shared observer, so a rail that narrows later drops it too.
  const { measure, cut } = useCutText();
  return (
    <Typography
      ref={measure}
      variant="hint"
      sx={{
        flex: 1,
        minWidth: 0,
        display: "block",
        overflow: "hidden",
        whiteSpace: "nowrap",
        visibility: cut ? "hidden" : undefined,
      }}
    >
      {text}
    </Typography>
  );
}

/** The run-order number on a member or flat row, in the gutter left of the tick. */
const PLACE_NUM_SX = {
  ...TABULAR,
  flexShrink: 0,
  width: CONTROLS.queueRail.numW,
  textAlign: "right",
} as const;

/** A champion's short display name — the one spelling every row of the rail uses. */
const shortNamer =
  (data: AccountData, heroOf: HeroOf, t: TranslateFn) =>
  (heroId: number): string =>
    champDisplayShortName(
      data.champions.find((c) => c.id === heroId),
      heroOf,
      t,
    );

/** One reserved line of the live block. `reading` = the promoted line;
 *  `holds` = a taller reserve (px) for a line that carries a portrait. */
function NowLine({
  reading,
  holds,
  hidden,
  children,
}: {
  reading?: boolean;
  holds?: number;
  /** Laid out and invisible: an idle block keeps every line's height. */
  hidden?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Stack
      direction="row"
      spacing={0.75}
      sx={{
        alignItems: reading ? "baseline" : "center",
        justifyContent: "space-between",
        minWidth: 0,
        visibility: hidden ? "hidden" : undefined,
        minHeight:
          holds ?? (reading ? CONTROLS.queueRail.nowReadingLine : CONTROLS.queueRail.nowLine),
      }}
    >
      {children}
    </Stack>
  );
}

/** A group drop zone's frame: a dashed outline that lights while an entry is
 *  over it, drawn transparent otherwise so lighting moves nothing. */
const dropZoneSx = (isOver: boolean) =>
  ({
    borderRadius: CONTROLS.badgeRadius,
    outline: "1px dashed",
    outlineColor: isOver ? "primary.main" : "transparent",
    outlineOffset: 2,
  }) as const;

/** The id a group's drop zone answers to: dropping an entry on a group's
 *  header, or on an empty group, moves it to the end of that group. */
const GROUP_DROP_PREFIX = "group:";
/** The drop zone that starts a new gear group at the end (shown while an
 *  entry is dragged). Not a group id: ids are never this. */
const NEW_GROUP_DROP = `${GROUP_DROP_PREFIX}+new`;

/** While an entry is dragged: a dashed zone after the last gear group. Same
 *  look as an empty group; dropping on it adds a gear group and moves the
 *  entry in. */
function NewGroupZone() {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: NEW_GROUP_DROP });
  return (
    <Box ref={setNodeRef} {...{ [GROUP_ATTR]: "new" }} sx={dropZoneSx(isOver)}>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          pl: CONTROLS.pad.tight,
          pr: CONTROLS.pad.tight,
          minHeight: CONTROLS.queueRail.rowLine,
        }}
      >
        <Typography variant="caps">{t("queue.groupNewZone")}</Typography>
      </Stack>
      <TruncatedText
        variant="hint"
        text={t("queue.groupNewZoneHint")}
        sx={{ pl: CONTROLS.pad.tight, pr: CONTROLS.pad.tight, color: "text.secondary" }}
      />
    </Box>
  );
}

/**
 * A FLAT gear group's rows (Flatten): ONE numbered order across the group's
 * teams, each champion once at her highest place. A row is a champion of any
 * of the teams, so it drags across team boundaries; the team's colour mark and
 * name ride on its detail line, and a champion who is in other entries of the
 * group too carries a "+N" badge whose hover names them (her hidden copies).
 * Each row is its own frame with the member row's columns, so the rows of one
 * group share their left edge, baseline and height.
 */
function FlatRows({
  group,
  data,
  heroOf,
  ctx,
  session,
  watch,
  onShowResults,
}: {
  group: GroupId;
  data: AccountData;
  heroOf: HeroOf;
  ctx: QueueCtx;
  session: QueueSession;
  watch: SearchWatch;
  onShowResults: (heroId: number, teamId: string | null, results: boolean) => void;
}) {
  // Read on every render: the queue is mutated in place (see `QueueCard`).
  "use no memo";
  const t = useT();
  const queue = session.queue;
  const rows = flatRows(queue, group, data.teams);
  const aim = useRerunAim();
  const scope = aim
    ? rerunScope(aim.entryId, aim.heroId, aim.mode, aim.teams ?? data.teams, aim.draft)
    : null;
  const running = groupRuns(queue, group);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: CONTROLS.dragThreshold } }),
  );
  const heroName = shortNamer(data, heroOf, t);
  const entryName = (e: QueueEntry) =>
    e.kind === "team"
      ? (data.teams.teams[e.teamId]?.name ?? t("queue.deletedTeam"))
      : heroName(e.heroId);
  return (
    <DndContext
      sensors={lockedSensors(sensors, running)}
      collisionDetection={closestCenter}
      modifiers={railModifiers}
      onDragEnd={(e) => {
        if (e.over == null || e.active.id === e.over.id) return;
        const from = rows.find((r) => flatSlotKey(r.slot) === e.active.id);
        const to = rows.find((r) => flatSlotKey(r.slot) === e.over?.id);
        if (from && to) moveFlat(group, from.slot, to.slot, data.teams);
      }}
    >
      <SortableContext
        items={rows.map((r) => flatSlotKey(r.slot))}
        strategy={verticalListSortingStrategy}
      >
        <Stack sx={{ ...FRAMED, py: CONTROLS.pad.tight }}>
          {rows.map((row, i) => {
            const entry = queue.entries.find((e) => e.id === row.slot.entryId);
            if (!entry) return null;
            const copies = row.hidden
              .map((h) => queue.entries.find((e) => e.id === h.entryId))
              .filter((e): e is QueueEntry => e != null)
              .map((e) => markName(entryName(e)));
            return (
              <FlatRow
                key={flatSlotKey(row.slot)}
                entry={entry}
                heroId={row.slot.heroId}
                place={i + 1}
                copies={copies}
                data={data}
                heroOf={heroOf}
                ctx={ctx}
                session={session}
                watch={watch}
                scope={scope}
                heroName={heroName}
                onShowResults={onShowResults}
              />
            );
          })}
        </Stack>
      </SortableContext>
    </DndContext>
  );
}

function FlatRow({
  entry,
  heroId,
  place,
  copies,
  data,
  heroOf,
  ctx,
  session,
  watch,
  scope,
  heroName,
  onShowResults,
}: {
  entry: QueueEntry;
  heroId: number;
  place: number;
  /** The names of the entries holding her hidden copies. */
  copies: string[];
  data: AccountData;
  heroOf: HeroOf;
  ctx: QueueCtx;
  session: QueueSession;
  watch: SearchWatch;
  scope: RerunScope | null;
  heroName: (id: number) => string;
  onShowResults: (heroId: number, teamId: string | null, results: boolean) => void;
}) {
  "use no memo";
  const t = useT();
  const team = entry.kind === "team" ? (data.teams.teams[entry.teamId] ?? null) : null;
  const plan = queuePlanOf(team);
  const champ = data.champions.find((c) => c.id === heroId);
  const live = session.current?.entryId === entry.id && session.current.heroId === heroId;
  const keepsWorn = useMemo(
    () =>
      entry.kind === "team" && plan
        ? memberKeepsWorn(ctx, entry, heroId, plan, team?.battle.place ?? null)
        : false,
    // `data` is what `ctx.data()` answers: a new account snapshot re-resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
    [ctx, entry, plan, heroId, data],
  );
  const recorded = entry.kind === "team" ? entry.members[String(heroId)] : entry.state;
  const aside = entry.kind === "team" ? memberSkipped(entry, heroId) : entry.skipped;
  const notRun = entry.kind === "team" && recorded == null && entry.state === "done" && !aside;
  const stopped = session.stopped?.entryId === entry.id && session.stopped.heroId === heroId;
  const mark = memberMark({
    live,
    paused: watch.paused,
    stopped,
    builtAbove: false,
    notRun,
    aside,
    keepsWorn,
    recorded,
  });
  const gain =
    entry.kind === "team"
      ? recorded === "done"
        ? outcomeGainLabel(entry.outcomes[String(heroId)])
        : null
      : entry.state === "done"
        ? outcomeGainLabel(entry.outcome)
        : null;
  const memberIds = queueMemberIds(team);
  const teamId = entry.kind === "team" ? entry.teamId : null;
  const inert = session.running ? t("queue.rerunAloneInert") : null;
  const name = heroName(heroId);
  const teamName = team?.name ?? (entry.kind === "team" ? t("queue.deletedTeam") : null);
  return (
    <SortableMemberRow
      id={flatSlotKey({ entryId: entry.id, heroId })}
      place={place}
      sx={{
        alignItems: "center",
        pl: 0,
        pr: CONTROLS.pad.tight,
        // The member row's own height and dimming, so the rows line up
        // column for column with a team-by-team group's.
        minHeight: CONTROLS.queueRail.memberRowHeight,
        opacity: aside ? CONTROLS.queueRail.quietOpacity : 1,
        ...(live ? runningEdge() : {}),
      }}
    >
      {(grab) => (
        <>
          <Typography variant="hint" sx={PLACE_NUM_SX}>
            {place}
          </Typography>
          <Box sx={{ display: "flex" }}>
            <RunTick
              on={!aside}
              onChange={(on, all) =>
                entry.kind === "team"
                  ? all
                    ? setAllMembersSkipped(entry.id, memberIds, !on, data)
                    : setMemberSkipped(entry.id, heroId, !on, data)
                  : all
                    ? setAllSkipped(!on, data)
                    : setSkipped(entry.id, !on, data)
              }
              t={t}
            />
          </Box>
          {/* Her team's colour, named on hover: the one thing a flat row says
              that a team's own rows leave to the team's header. A single has no
              team, and the slot stays. */}
          {teamName ? (
            <IconLabel label={teamName}>
              <Box sx={{ display: "flex" }}>
                <ColorDot color={team?.color ?? undefined} />
              </Box>
            </IconLabel>
          ) : (
            <Box sx={{ display: "flex", visibility: "hidden" }}>
              <ColorDot />
            </Box>
          )}
          {champ && (
            <ChampFace
              champ={champ}
              name={rosterRowOf(champ, heroOf).name ?? ""}
              source={entry.kind === "team" ? memberSource(team, champ) : { k: "copy", heroId }}
            >
              <ChampAvatar
                champ={rosterRowOf(champ, heroOf)}
                size={CONTROLS.queueRail.memberAvatar}
              />
            </ChampFace>
          )}
          <ButtonBase
            {...grab}
            onClick={() => onShowResults(heroId, teamId, false)}
            onDoubleClick={() => onShowResults(heroId, teamId, true)}
            sx={{
              ...NAME_SHRINK_SX,
              display: "flex",
              justifyContent: "flex-start",
              textAlign: "left",
              borderRadius: CONTROLS.badgeRadius,
              "&:hover": { bgcolor: "action.hover" },
            }}
          >
            <MeasuredHover label={name}>
              {(ref) => (
                <Typography
                  ref={ref}
                  variant="hint"
                  noWrap
                  sx={{
                    ...NAME_SX,
                    color: "text.primary",
                    fontStyle: aside ? "italic" : undefined,
                  }}
                >
                  {name}
                </Typography>
              )}
            </MeasuredHover>
          </ButtonBase>
          <GainMark
            gain={gain}
            lead={
              copies.length > 0 && (
                <CountBadge
                  label={t("queue.flatCopies", { count: copies.length })}
                  // name-mark-allow: the entry names are marked where `copies` is built
                  tip={t("queue.flatCopiesTip", { names: copies.join(", ") })}
                />
              )
            }
          />
          <StateMark state={mark} aim={aimMarkOf(scope, entry.id, heroId)} />
          <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
            <RerunPresses
              entryId={entry.id}
              heroId={heroId}
              alone
              fromInert={inert}
              aloneInert={inert}
              onAlone={() => rerunAlone(entry.id, heroId, ctx)}
              onFrom={() => rerunMemberFrom(entry.id, heroId, ctx)}
              data={data}
              heroName={heroName}
            />
          </Stack>
        </>
      )}
    </SortableMemberRow>
  );
}

/**
 * ONE GROUP of the queue: its header, then its rows, or one quiet line while
 * it is empty. Gear groups are always drawn; Solo only while it holds
 * something or while an entry is dragged (see QueueCard), so a drop target
 * is always there.
 *
 * The header is the name in the hint's small caps (a name heads a group of
 * rows), a count badge whose hover says it in words, and the ⋯ menu the
 * right-click opens too. The two slots before the ⋯ are Flatten's and
 * Equip all's, drawn in every group and hidden in Solo, so no header's boxes
 * differ from another's.
 */
function GroupBlock({
  group,
  queue,
  runningHere,
  draftHere,
  teams,
  equipCount,
  onEquipAll,
  children,
}: {
  group: GroupId;
  queue: OptimizerQueue;
  /** How many champions **Equip all** would put a build on (0 = inert). */
  equipCount: number;
  onEquipAll: () => void;
  /** The account's teams: Flatten reads who is in them. */
  teams: Teams | null;
  /** The page's draft is drawn in this group, so it is not empty to look at. */
  draftHere: boolean;
  /** The live search is in this group — removing it stops the run first. */
  runningHere: boolean;
  children: ReactNode;
}) {
  // The queue is mutated in place: its names and counts must be read on every
  // render, never cached on its identity (see `QueueCard`).
  "use no memo";
  const t = useT();
  const confirm = useConfirm();
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const { setNodeRef, isOver } = useDroppable({ id: `${GROUP_DROP_PREFIX}${group}` });
  const name = groupName(queue, group, t);
  // What the group will run: its entries, the page's draft included.
  const stored = entriesOf(queue, group).length;
  const count = stored + (draftHere ? 1 : 0);
  const solo = group === SOLO;
  const flat = isFlat(queue, group);
  const at = queue.groups.indexOf(group);
  const rank = solo ? "solo" : "gear";
  const glyph = { fontSize: CONTROLS.actionGlyph };
  // No provider (a manual's example card) reads as connected.
  const online = useAppOptional()?.online !== false;
  const equipInert = !online
    ? t("teams.applyOffline")
    : equipCount === 0
      ? t("queue.equipGroupInert")
      : null;
  /** Takes the group's entries out, and the group with them where it is a
   *  gear group. Asks first, and stops a run that is inside it. */
  const remove = async (withGroup: boolean) => {
    if (stored > 0) {
      const ok = await confirm({
        title: t(withGroup ? "queue.groupRemoveTitle" : "queue.groupClearTitle", {
          name: markName(name),
        }),
        detail: t(runningHere ? "queue.groupRemoveRunning" : "queue.groupRemoveDetail", {
          count: stored,
        }),
        action: t("common.remove"),
      });
      if (!ok) return;
    }
    if (runningHere) stopQueueNow();
    if (withGroup) removeGroup(group);
    else clearGroup(group);
  };
  return (
    <Box
      ref={setNodeRef}
      {...{ [GROUP_ATTR]: rank }}
      // The drop zone lights while an entry is over it (a row over a row
      // answers as itself, so this shows on the header and the empty line).
      sx={dropZoneSx(isOver)}
    >
      <Stack
        direction="row"
        {...rowMenuProps(name, setMenuAt, { heading: true })}
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.wrap,
          pl: CONTROLS.pad.tight,
          pr: CONTROLS.pad.tight,
          minHeight: CONTROLS.queueRail.rowLine,
        }}
      >
        <Explainer tip={t(solo ? "queue.groupSoloDetail" : "queue.groupGearDetail")} wrap>
          <Typography variant="caps" sx={{ flexShrink: 0 }}>
            {name}
          </Typography>
        </Explainer>
        <CountBadge label={count} tip={t("queue.groupCount", { count })} />
        <Box sx={{ flex: 1 }} />
        {/* FLATTEN's slot, drawn in every group and hidden in Solo (which has
            none): a toggle, lit cyan while the group is flat. It is inert
            while the group runs, and says why. */}
        <IconLabel
          label={flat ? t("queue.flattenBack") : t("queue.flatten")}
          detail={
            runningHere
              ? t("queue.flattenInert")
              : flat
                ? t("queue.flattenBackDetail")
                : t("queue.flattenDetail")
          }
        >
          <IconButton
            aria-hidden={solo ? true : undefined}
            aria-label={flat ? t("queue.flattenBack") : t("queue.flatten")}
            aria-pressed={solo ? undefined : flat}
            tabIndex={solo ? -1 : undefined}
            onClick={() => {
              if (!solo && !runningHere) setFlat(group, !flat, teams);
            }}
            sx={{ visibility: solo ? "hidden" : undefined }}
            data-group-slot="flatten"
          >
            <LowPriorityRounded
              sx={{
                ...glyph,
                color: runningHere ? "text.disabled" : flat ? "info.main" : "text.secondary",
              }}
            />
          </IconButton>
        </IconLabel>
        {/* EQUIP ALL — the rows' hanger for the whole group, hidden in Solo
            (its entries keep nothing from each other, so two of them may
            want one piece). Inert, not absent, and says why. */}
        <IconLabel label={t("queue.equipGroupHint")} detail={equipInert ?? undefined}>
          <IconButton
            aria-hidden={solo ? true : undefined}
            aria-label={t("queue.equipGroup")}
            tabIndex={solo ? -1 : undefined}
            onClick={() => {
              if (!solo && equipInert == null) onEquipAll();
            }}
            sx={{ visibility: solo ? "hidden" : undefined }}
            data-group-slot="equip"
          >
            <CheckroomRounded
              sx={{ ...glyph, color: equipInert == null ? "primary.main" : "text.disabled" }}
            />
          </IconButton>
        </IconLabel>
        <MoreButton onOpen={setMenuAt} />
      </Stack>
      <RowMenu
        at={menuAt}
        onClose={() => setMenuAt(null)}
        heading={t("queue.groupMenuTitle")}
        name={name}
        arrange={
          solo
            ? undefined
            : [
                ...moveRows(t, {
                  first: at <= 0,
                  last: at >= queue.groups.length - 1,
                  move: (by) => {
                    setMenuAt(null);
                    moveGroup(group, by);
                  },
                }),
              ]
        }
        del={
          solo
            ? {
                label: t("queue.groupClear"),
                disabled: stored === 0,
                noKey: true,
                run: () => void remove(false),
              }
            : queue.groups.length <= 1
              ? // The only gear group cannot go (a queue always has one): its
                // menu clears it instead, and the group stays.
                {
                  label: t("queue.groupClearGroup"),
                  disabled: stored === 0,
                  noKey: true,
                  run: () => void remove(false),
                }
              : {
                  label: t("queue.groupRemove"),
                  noKey: true,
                  run: () => void remove(true),
                }
        }
      />
      <Stack spacing={0.5}>
        {children}
        {count === 0 && (
          <TruncatedText
            variant="hint"
            text={t("queue.groupEmpty")}
            sx={{ pl: CONTROLS.pad.tight, pr: CONTROLS.pad.tight, color: "text.secondary" }}
          />
        )}
      </Stack>
    </Box>
  );
}

export function QueueCard({
  data,
  heroOf,
  onEditTeam,
  onShowResults,
  onStopOrphan,
  onMoveMember,
  onSaveTags,
  ctx,
  draft = null,
  draftTeam = null,
  selectedId = null,
  session = queueSession,
  watch: w = searchWatch,
}: {
  /** The page's subject as a waiting row, last in the list — see the header.
   *  Not in `session.queue`: it joins only when the page keeps it. */
  draft?: QueueEntry | null;
  /** The stand-in team of a draft that is the unsaved scratch (no stored team
   *  to read its name and members from). */
  draftTeam?: Team | null;
  /** The kept entry that is the page's subject, drawn lit. */
  selectedId?: string | null;
  data: AccountData;
  heroOf: HeroOf;
  /** Jump to this team's Team setup tab — also how a plan-less team gets a
   *  plan. */
  onEditTeam: (teamId: string) => void;
  /** Open this champion's Results tab — every row is a link. `teamId` names
   *  the team whose run the row belongs to (null for a free single). */
  /** Show this champion on the page — her team with her. `results` = the
   *  DOUBLE-click: open her Results tab as well. A single click switches
   *  the champion and nothing else: the tab and the
   *  scroll stay where they are. */
  onShowResults: (heroId: number, teamId: string | null, results: boolean) => void;
  /** End an ORPHAN search (reattached after a webview reload, no drive loop
   *  behind it): `finish` keeps the best found so far, otherwise it is
   *  dropped. The page owns the session tag this writes. */
  onStopOrphan: (finish: boolean) => void;
  /** Reorder a queued team's members: `heroId` takes `toHeroId`'s place. */
  onMoveMember: MoveMember;
  /** Saves tags from the equip dialog's Tag menu (none: no menu). */
  onSaveTags?: (tags: Tags) => void;
  ctx: QueueCtx;
  /** The queue and the search the card draws — the runner's own, unless a
   *  page manual hands it an example (`manualShots/optimizer.tsx`). */
  session?: QueueSession;
  watch?: SearchWatch;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  /** What an idle live block reads in every slot: no run, no number — the
   *  run strip's own word for it. */
  const IDLE = t("run.nowIdle");
  const epoch = useQueueEpoch();
  const confirm = useConfirm();
  const running = session.running;
  const queue = session.queue;
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  /** The row whose Equip is open. The dialog is mounted per press and keyed
   *  on what it would move, so a stale plan can never render against a
   *  result that has since changed. */
  const [equipping, setEquipping] = useState<string | null>(null);
  /** The gear group whose **Equip all** is open — one dialog over every
   *  finished entry in it. */
  const [equippingGroup, setEquippingGroup] = useState<GroupId | null>(null);

  /** WHICH TEAMS ARE OPEN — held by the card, not by each row, because the
   *  chevron's Ctrl/right-click acts on every team at once.
   *
   *  A LATCH, never a mirror of the run: the run
   *  only ever OPENS a team; nothing but the chevron closes one. */
  /** A team WAITING in the queue is open when it first appears
   *  (Optimizer rework): its run order is the thing to read and drag. `seen`
   *  keeps that to the first time, so a fold stays folded. */
  const [openTeams, setOpenTeams] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        [...queue.entries, ...(draft ? [draft] : [])]
          .filter((e) => e.kind === "team" && e.state === "waiting")
          .map((e) => e.id),
      ),
  );
  const [seen, setSeen] = useState<ReadonlySet<string>>(
    () => new Set([...queue.entries, ...(draft ? [draft] : [])].map((e) => e.id)),
  );
  const draftId = draft?.id ?? null;
  const [seenAt, setSeenAt] = useState<{ epoch: number; draftId: string | null }>({
    epoch,
    draftId,
  });
  if (seenAt.epoch !== epoch || seenAt.draftId !== draftId) {
    setSeenAt({ epoch, draftId });
    const fresh = [...queue.entries, ...(draft ? [draft] : [])].filter((e) => !seen.has(e.id));
    if (fresh.length > 0) {
      setSeen((prev) => new Set([...prev, ...fresh.map((e) => e.id)]));
      const open = fresh.filter((e) => e.kind === "team" && e.state === "waiting");
      if (open.length > 0) setOpenTeams((prev) => new Set([...prev, ...open.map((e) => e.id)]));
    }
  }
  const liveEntryId = session.current?.entryId ?? null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (liveEntryId !== openedFor) {
    setOpenedFor(liveEntryId);
    if (liveEntryId != null) setOpenTeams((prev) => new Set(prev).add(liveEntryId));
  }
  /** Pruned whenever the queue changes, keyed on the EPOCH: the queue module
   *  mutates its entry array in place, so the array's identity says nothing
   *  about whether it changed. */
  const [prunedAt, setPrunedAt] = useState(epoch);
  if (prunedAt !== epoch) {
    setPrunedAt(epoch);
    setOpenTeams((prev) => {
      const alive = new Set([...queue.entries.map((e) => e.id), ...(draft ? [draft.id] : [])]);
      const next = new Set([...prev].filter((id) => alive.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }
  const toggleMembers = (entryId: string, all: boolean) => {
    // Direction AND result both come from the updater's `prev`, never from
    // the render closure: the latch above can open the live entry in the same
    // batch as a press.
    setOpenTeams((prev) => {
      const opening = !prev.has(entryId);
      if (all)
        return opening
          ? new Set(queue.entries.filter((e) => e.kind === "team").map((e) => e.id))
          : new Set<string>();
      const next = new Set(prev);
      if (opening) next.add(entryId);
      else next.delete(entryId);
      return next;
    });
  };
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor));
  /** An entry is being dragged: an empty Solo shows itself as a drop zone. */
  const [dragging, setDragging] = useState(false);
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(false);
    const over = e.over?.id;
    if (over == null || e.active.id === over) return;
    // The draft is not in the queue: a drop on the bin takes it out as its bin
    // does, anywhere else keeps it first and moves the kept entry, so the
    // drop's place wins over "the end of the last group". A drag that is
    // cancelled or lands on itself never gets here, so keeps nothing.
    let activeId = String(e.active.id);
    if (draft && activeId === draft.id) {
      if (isBin(e.over)) {
        void removeQueued(activeId, false, ctx, confirm, t);
        return;
      }
      const kept = ctx.keepDraft?.();
      if (!kept) return;
      activeId = kept;
    }
    if (isBin(e.over)) {
      void removeQueued(activeId, activeId === liveEntryId, ctx, confirm, t);
      return;
    }
    // A drop on a group's header or empty line (`GROUP_DROP_PREFIX`) takes the
    // entry to the end of that group; on a row, to that row's place — and into
    // its group, which is the way an entry changes group.
    const overId = String(over);
    if (overId === NEW_GROUP_DROP) {
      moveEntryToNewGroup(activeId, data.teams, t);
      return;
    }
    if (overId.startsWith(GROUP_DROP_PREFIX)) {
      moveEntry(
        activeId,
        queue.entries.length,
        data.teams,
        overId.slice(GROUP_DROP_PREFIX.length),
        t,
      );
      return;
    }
    const to = queue.entries.findIndex((x) => x.id === over);
    if (to >= 0) moveEntry(activeId, to, data.teams, queue.entries[to].group, t);
  };

  // Keyed on the EPOCH, not on `queue.entries` (mutation in place).
  const counts = useMemo(() => {
    let done = 0;
    let doneTicked = 0;
    let waiting = 0;
    for (const e of queue.entries) {
      if (e.state === "done") {
        done++;
        if (!e.skipped) doneTicked++;
      } else if (!e.skipped && (e.state === "waiting" || e.state === "live")) waiting++;
    }
    const held = Object.values(queue.reserved).reduce((n, p) => n + p.length, 0);
    // What RESTART would release: a set-aside subject keeps its holds,
    // so its pieces are not on the table and the confirm
    // must not count them — or ask at all when they are all there is.
    let releasable = 0;
    for (const [key, pieces] of Object.entries(queue.reserved)) {
      const [id, member] = key.split(":");
      const e = queue.entries.find((x) => x.id === id);
      if (e && subjectAside(e, member != null ? Number(member) : undefined)) continue;
      releasable += pieces.length;
    }
    // Finished Solo rows — they stay until the user sweeps them.
    const finishedSolo = queue.entries.filter(
      (e) => !reservesGear(e) && (e.state === "done" || e.state === "failed"),
    ).length;
    return {
      done,
      doneTicked,
      waiting,
      held,
      releasable,
      finishedSolo,
      total: queue.entries.length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the epoch is the queue's change signal (mutation in place)
  }, [queue, epoch]);

  // ---------------------------------------------------------------------
  // THE LIVE SUBJECT — the queue's current entry, an orphan search, the
  // subject a Stop dropped, or a team left part-way by an app restart.
  // ---------------------------------------------------------------------
  const current = session.current;
  const stopped = session.stopped;
  const orphanLive = w.live && w.orphan;
  const partialTeam = queue.entries.find(isPartialTeam) ?? null;
  /** ACTIVE = the queue has started and has not settled. This is the one
   *  predicate that changes the card's shape (see the header). */
  const active = running || w.live || stopped != null || partialTeam != null;

  const subjectEntry: QueueEntry | null = current
    ? (queue.entries.find((e) => e.id === current.entryId) ?? null)
    : orphanLive
      ? null
      : stopped
        ? (queue.entries.find((e) => e.id === stopped.entryId) ?? null)
        : partialTeam;
  const subjectTeam =
    subjectEntry?.kind === "team" ? (data.teams.teams[subjectEntry.teamId] ?? null) : null;
  const subjectMembers = queueMemberIds(subjectTeam);
  const subjectHeroId: number | null = current
    ? current.heroId
    : orphanLive
      ? w.championId
      : stopped
        ? stopped.heroId
        : subjectEntry?.kind === "team"
          ? // The member Play would pick up: the first with no record.
            (subjectMembers.find(
              (id) => subjectEntry.members[String(id)] == null && !memberSkipped(subjectEntry, id),
            ) ?? null)
          : subjectEntry?.kind === "single"
            ? subjectEntry.heroId
            : null;
  const heroShort = shortNamer(data, heroOf, t);
  const subjectChamp =
    subjectHeroId != null ? data.champions.find((c) => c.id === subjectHeroId) : undefined;
  const subjectMark: MarkState = w.live ? (w.paused ? "paused" : "live") : "stopped";
  /** The subject, on ONE line: the member and her place in the team, or the
   *  single; then the stack position. `·`-joined the way the runner's own
   *  stack label is; ellipsed past the lane.
   *
   *  THIS is where the running subject is named. It
   *  was briefly cut as a duplicate of the row below — the wrong half of the
   *  pair: the block is the readout you watch while a search runs, and the
   *  row is the queue's list. The DUPLICATION was real, so the row's copy of
   *  the member progress and the member's name went instead. */
  const subjectNth =
    subjectTeam && subjectHeroId != null ? subjectMembers.indexOf(subjectHeroId) + 1 : 0;
  const subjectLine = [
    subjectTeam && subjectHeroId != null
      ? subjectNth > 0
        ? // A STRING, marks and all: `nameMarks` gives a node, which the join
          // below would print as "[object Object]". The marks are drawn where
          // the line is rendered.
          t("optimizer.memberNthOf", {
            name: markName(heroShort(subjectHeroId)),
            nth: subjectNth,
            total: subjectMembers.length,
          })
        : heroShort(subjectHeroId)
      : subjectHeroId != null
        ? heroShort(subjectHeroId)
        : "",
    subjectTeam?.name ?? null,
    w.live && w.setup
      ? t("queue.npSetup", { what: w.setup.what, nth: w.setup.nth + 1, total: w.setup.total })
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  /** The readout: the watcher's own while a search is live, the snapshot a
   *  Stop kept otherwise, nothing for a part-way team with no record. */
  const readout = w.live
    ? { progress: w.progress, stage: w.stage, bestAt: w.bestAt, elapsedMs: searchElapsedMs(w) }
    : stopped
      ? {
          progress: stopped.progress,
          stage: stopped.stage,
          bestAt: stopped.bestAt,
          elapsedMs: stopped.elapsedMs,
        }
      : { progress: null, stage: null, bestAt: null, elapsedMs: null };
  const stageOf = phaseStage(readout.progress?.phase);
  /** Settled only means something on the final proving walk; earlier stages
   *  honestly show —. The percentage STANDS while the search is parked:
   *  pausing does not undo the work. */
  const settledText =
    readout.progress?.phase === "exhaustive" && readout.stage
      ? t("optimizer.percent", { n: fixed(readout.stage.cmax * 100, 1) })
      : NO_VALUE;
  const barValue =
    readout.stage && readout.progress?.phase === readout.stage.phase
      ? Math.min(100, readout.stage.cmax * 100)
      : 0;
  /** The caption: the rate, or "parked", or "stopped" — and the subject's
   *  search clock beside it.
   *
   *  NO TIME LEFT. It used to carry `stageEta`, which
   *  estimates the CURRENT STAGE only — one of four — so it read as a
   *  prediction about the run and matched nothing else on the card. A number
   *  that answers a question nobody asked is worse than no number: the rate
   *  and the elapsed clock say what is happening without claiming to know
   *  when it ends. */
  const captionLeft = !w.live
    ? t("queue.npStopped")
    : w.paused
      ? ""
      : w.rate != null
        ? t("optimizer.ratePerSecond", { rate: fmtRate(t, w.rate) })
        : "";
  const elapsedText = readout.elapsedMs == null ? "…" : clockLabel(t, readout.elapsedMs);
  const evaluatedText = t("queue.npEvaluated", {
    n: readout.progress ? grouped(readout.progress.evaluated) : "…",
  });
  // Converged ONLY during the full search: a quiet spell in the earlier
  // stages proves nothing. Same predicate drives
  // the amber readout and the green Finish: one signal, two cues.
  const gainText =
    w.live && w.paused
      ? t("optimizer.paused")
      : t("queue.npGain", { ago: gainValue(t, readout.bestAt) });

  /** The name a row wears: its team's (the draft's stand-in team for the
   *  unsaved scratch), or its champion's. */
  const entryLabel = (e: QueueEntry): string =>
    e.kind === "team"
      ? ((e === draft ? draftTeam : null)?.name ??
        data.teams.teams[e.teamId]?.name ??
        t("queue.deletedTeam"))
      : heroShort(e.heroId);
  /** WHAT ▶ WILL RUN, in order, by the names their rows wear: every ticked
   *  entry still waiting, then the draft. Said on the message line while the
   *  queue is idle. */
  const runNames = [...queue.entries, ...(draft ? [draft] : [])]
    .filter((e) => !e.skipped && (e.state === "waiting" || e.state === "live"))
    .map(entryLabel);
  const idleLine =
    runNames.length === 0
      ? ""
      : runNames.length === 1
        ? t("queue.idleRuns", { first: runNames[0] })
        : runNames.length === 2
          ? t("queue.idleRunsTwo", { first: runNames[0], second: runNames[1] })
          : t("queue.idleRunsMore", { first: runNames[0], count: runNames.length - 1 });
  // Stopped on a champion: the one-line message says her name, its hover
  // shows her face beside it ("A name in a hover is shown, not just said").
  const stoppedOn =
    active && !running && !w.live && subjectHeroId != null
      ? {
          id: subjectHeroId,
          typeId: data.champions.find((c) => c.id === subjectHeroId)?.typeId ?? 0,
          name: heroShort(subjectHeroId),
        }
      : null;
  const stoppedVerbs = { play: t("queue.play"), restart: t("queue.restart") };
  /** THE MESSAGE LINE — one reserved line in both frames: the runner's note
   *  (a dry pool, a failure, naming the holder), the equips that did not
   *  run, or what a stopped queue's presses will do. */
  const message = session.note
    ? t(session.note.key, noteParams(t, session.note.params))
    : session.skippedEquips.length > 0
      ? t("queue.notEquipped", { n: session.skippedEquips.length })
      : // Only when the queue is actually STOPPED. `running && !w.live` is
        // the ordinary gap between two entries.
        stoppedOn != null
        ? // name-mark-allow: the one-line message; its hover (`messageHover`) shows her face
          nameMarks(t("queue.npStoppedHint", { name: markName(stoppedOn.name), ...stoppedVerbs }))
        : "";
  const messageHover =
    session.note == null && session.skippedEquips.length > 0 ? (
      // One line per champion, her face beside her name.
      <TipList
        items={session.skippedEquips.map(({ heroId, name, error }) => {
          const champion = (
            <ChampName
              face={{
                id: heroId,
                typeId: data.champions.find((c) => c.id === heroId)?.typeId ?? 0,
                name,
              }}
            />
          );
          return error == null
            ? tNodes(t, "queue.equipNotConnected", {}, { champion })
            : tNodes(t, "queue.equipFailed", { error: uiMsgFromError(t, error) }, { champion });
        })}
      />
    ) : session.note == null && stoppedOn != null ? (
      tNodes(t, "queue.npStoppedHint", stoppedVerbs, { name: <ChampName face={stoppedOn} /> })
    ) : (
      message
    );

  // ---------------------------------------------------------------------
  // THE TRANSPORT
  // ---------------------------------------------------------------------
  const somethingLive = (running && current != null) || orphanLive;
  const parked = w.live && w.paused;
  const showPause = (running && !session.pauseAfter) || (orphanLive && !parked);
  const isResume = (running && session.pauseAfter) || (orphanLive && parked);
  /** ▶ runs the draft too, so a draft alone is something to play. */
  const waitingAny = counts.waiting + (draft ? 1 : 0);
  const playInert =
    !isResume && (counts.total + (draft ? 1 : 0) === 0 || waitingAny === 0 || ctx.manualBusy());
  const playDetail = isResume
    ? t("queue.resumeDetail")
    : counts.total === 0 && !draft
      ? t("queue.playDetailEmpty")
      : ctx.manualBusy()
        ? t("queue.playDetailBusy")
        : waitingAny === 0
          ? t("queue.playDetailSettled", { restart: t("queue.restart") })
          : stopped != null || partialTeam != null
            ? t("queue.playDetailResume")
            : undefined;
  const onPlay = () => {
    if (isResume) {
      if (running) startQueue(ctx);
      else toggleSearchPause();
      return;
    }
    // ▶ runs the queue WITH the draft: it is kept first, so it stays.
    if (!playInert) {
      ctx.keepDraft?.();
      startQueue(ctx);
    }
  };
  const onPause = () => {
    if (running) pauseQueue();
    else toggleSearchPause();
  };
  const onStop = () => {
    if (!somethingLive) return;
    if (running) stopQueueNow();
    else onStopOrphan(false);
  };
  const onFinish = () => {
    if (!somethingLive) return;
    if (running) skipCurrent();
    else onStopOrphan(true);
  };
  /** ↻ asks only when there is something to LOSE: finished entries holding
   *  gear. */
  const onRestart = async () => {
    if (counts.total === 0) return;
    if (
      counts.doneTicked > 0 &&
      counts.releasable > 0 &&
      !(await confirm({
        title: t("queue.restartTitle"),
        detail: t("queue.restartConfirmDetail", { n: counts.doneTicked, held: counts.releasable }),
        action: t("queue.restart"),
      }))
    )
      return;
    restartQueue(ctx);
  };

  /** The Equip dialog's targets, read fresh from the entry at render: the
   *  dialog is keyed on them, so a result changing under it remounts it. */
  const equipEntry = equipping ? (queue.entries.find((e) => e.id === equipping) ?? null) : null;
  const equipTeam =
    equipEntry?.kind === "team" ? (data.teams.teams[equipEntry.teamId] ?? null) : null;
  const equipTargets = equipEntry
    ? equipTargetsOf(equipEntry, queueMemberIds(equipTeam), data)
    : [];
  /** What a gear group's **Equip all** puts on (`groupEquipTargets`). No
   *  "Save to team": the group may hold several teams, and singles. */
  const groupTargets = (group: GroupId): EquipTarget[] =>
    groupEquipTargets(
      queue,
      group,
      data.teams,
      (heroId) => data.runs.get(heroId)?.builds,
      session.current?.entryId ?? null,
    );
  const equipAllTargets = equippingGroup != null ? groupTargets(equippingGroup) : [];
  /** "Save to team" in the dialog, for a TEAM row only:
   *  this is the Optimizer equipping a whole team, and the
   *  team's saved gear is nowhere on screen to update by hand. A single's
   *  row gets nothing — her press is the Pieces card's, beside her build.
   *  A locked team refuses the write anyway, so it is not offered. */
  const equipSaveToTeam: EquipSaveToTeam | undefined =
    equipEntry?.kind === "team" && equipTeam != null && teamEditable(equipTeam)
      ? {
          name: equipTeam.name,
          holds: (gear) => teamHoldsGear(equipTeam, gear),
          save: (landed) => {
            // Read the account FRESH at press time, like every other queue
            // write: the dialog has been open across a whole walk.
            const account = ctx.data();
            if (!account) return;
            const next = withRecordedGear(
              account.teams,
              equipEntry.teamId,
              landed,
              pieceIndex(account.pieces),
            );
            if (next) ctx.saveTeams(next);
          },
        }
      : undefined;

  // The card is ALWAYS on screen: pressing Optimize
  // brings it back instantly, so hiding it only made the rail jump on the
  // first run and taught nobody that the queue exists.
  return (
    <Card
      title={t("queue.cardTitle")}
      badge={
        /* The counter lives in the card's badge slot and STAYS there whenever
           the queue has entries. The ⋯ beside it holds the two clears — hidden
           while the runner drives: clearing a queue out from under its own
           search is not a thing to offer. */
        counts.total > 0 ? (
          <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
            <TruncatedText
              variant="hint"
              sx={TABULAR}
              text={t("queue.doneOfTotal", { done: counts.done, total: counts.total })}
            />
            {/* Hidden, not removed, while the runner drives: removing it
                slid the counter beside it. */}
            <Box sx={{ display: "flex", visibility: running ? "hidden" : undefined }}>
              <IconLabel label={t("queue.moreActions")}>
                <IconButton
                  aria-label={t("queue.moreActions")}
                  disabled={running}
                  onClick={(e) => setMenuAt(e.currentTarget)}
                >
                  <MoreHorizRounded fontSize="small" />
                </IconButton>
              </IconLabel>
            </Box>
          </Stack>
        ) : undefined
      }
      tip={t("queue.cardTip")}
    >
      <VerbMenu
        anchorEl={menuAt}
        onClose={() => setMenuAt(null)}
        alignEnd
        oneRow="Clear finished shows only while finished Solo rows stand"
      >
        {/* Finished Solo rows stay (nothing leaves the queue on its own);
            this sweeps them. They hold nothing, so it never asks. */}
        {counts.finishedSolo > 0 && (
          <MenuRow
            dense
            onClick={() => {
              setMenuAt(null);
              clearFinishedFree();
            }}
            icon={<MenuIcon of="clearFinished" />}
            label={t("queue.clearFinished")}
          />
        )}
        <MenuRow
          dense
          destructive
          onClick={async () => {
            setMenuAt(null);
            // ONE decision, not two: a reserving row's removal IS its release.
            const detail =
              counts.held === 0
                ? t("queue.clearDetail", { n: counts.total })
                : t("queue.clearDetailHeld", { n: counts.total, held: counts.held });
            if (
              await confirm({
                title: t("queue.clearTitle"),
                detail,
                action: t("common.clear"),
              })
            )
              clearQueue();
          }}
          icon={<MenuIcon of="clearAll" />}
          label={t("queue.clearQueue")}
        />
      </VerbMenu>
      {equipEntry && equipTargets.length > 0 && (
        <EquipPlanDialog
          key={`${equipEntry.id}:${equipTargets.map((x) => x.pieceIds.join(",")).join("|")}`}
          data={data}
          heroOf={heroOf}
          title={
            equipTeam
              ? t("teams.equipPlanTitle", { name: markName(equipTeam.name) })
              : t("queue.equipChampionTitle", {
                  name: markName(equipEntry.kind === "single" ? heroShort(equipEntry.heroId) : ""),
                })
          }
          targets={equipTargets}
          saveToTeam={equipSaveToTeam}
          onSaveTags={onSaveTags}
          onClose={() => setEquipping(null)}
        />
      )}
      {equippingGroup != null && equipAllTargets.length > 0 && (
        <EquipPlanDialog
          key={`${equippingGroup}:${equipAllTargets.map((x) => `${x.heroId}=${x.pieceIds.join(",")}`).join("|")}`}
          data={data}
          heroOf={heroOf}
          title={t("queue.equipGroupTitle", {
            name: markName(groupName(queue, equippingGroup, t)),
          })}
          targets={equipAllTargets}
          onSaveTags={onSaveTags}
          onClose={() => setEquippingGroup(null)}
        />
      )}
      <Stack spacing={0.75}>
        {/* THE TRANSPORT — four slots, always these four, always here. */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            gap: CONTROLS.gap.wrap,
          }}
        >
          {showPause ? (
            /* Pause PARKS the running search as well as holding the queue. */
            <TransportSlot
              label={t("queue.pauseHint")}
              detail={t("queue.pauseDetail")}
              ariaLabel={t("queue.pause")}
              onClick={onPause}
            >
              <PauseRounded />
            </TransportSlot>
          ) : (
            /* ▶ is the true counterpart of ⏸ and, on a queue with something
               waiting, the start. It never resets: the hover on a settled
               queue points at Restart instead. */
            <TransportSlot
              label={isResume ? t("queue.resumeHint") : t("queue.playHint")}
              detail={playDetail}
              ariaLabel={isResume ? t("queue.resume") : t("queue.play")}
              inert={playInert}
              go="primary"
              onClick={onPlay}
            >
              <PlayArrowRounded />
            </TransportSlot>
          )}
          {/* Still the error channel, so the one destructive press on the
              card is never mistaken for its neighbours. */}
          <TransportSlot
            label={t("queue.stopHint")}
            detail={
              somethingLive
                ? t("queue.stopDetail", { play: t("queue.play") })
                : t("queue.stopInert")
            }
            ariaLabel={t("queue.stop")}
            inert={!somethingLive}
            go="destructive"
            onClick={onStop}
          >
            <StopRounded />
          </TransportSlot>
          {/* Finish IS the "proving is optional" message:
              a converged run offers a green, slowly breathing
              Finish — stopping is completion, not abandonment. */}
          <TransportSlot
            label={t("queue.finishHint")}
            detail={
              !somethingLive
                ? t("queue.stopInert")
                : w.converged
                  ? t("queue.finishDetailConverged")
                  : t("queue.finishDetail")
            }
            ariaLabel={t("queue.finish")}
            inert={!somethingLive}
            color={w.converged ? "success" : undefined}
            breathe={somethingLive && w.converged}
            onClick={onFinish}
          >
            <SkipNextRounded />
          </TransportSlot>
          {/* RESTART throws every result away and searches the whole thing
              over — the opposite of resuming, so it is its own glyph and
              never shares a slot with ▶. */}
          <TransportSlot
            label={t("queue.restartHint")}
            detail={counts.total === 0 ? t("queue.restartInert") : t("queue.restartDetail")}
            ariaLabel={t("queue.restart")}
            inert={counts.total === 0}
            onClick={() => void onRestart()}
          >
            <RestartAltRounded />
          </TransportSlot>
        </Box>
        {/* THE LIVE BLOCK — the active frame's one extra. Five lines,
            reserved once (it was seven): who, the bar,
            the reading, its caption, the counters. A single, a team, a stack, paused or
            stopped all draw into the same box. */}
        {/* THE BLOCK is drawn whenever the queue has rows or a draft, idle
            included, so a run starting moves nothing (a press never moves a
            control). Idle, it draws the running readout's own lines with their
            labels and "—" values; the first line says what ▶ will run when
            that fits. Only a queue with nothing in it is LEAN. */}
        {(active || queue.entries.length > 0 || draft) && (
          <Stack spacing={0.25} sx={{ mt: CONTROLS.gap.wrap }}>
            {/* 1 · the subject, ONLY when no row below names her (an orphan
              search). Same mark and portrait a row would have carried. The
              line itself is always there, so her arrival moves nothing. */}
            <NowLine holds={avatarFrame(CONTROLS.queueRail.avatar)}>
              {!active && idleLine !== "" && <FitOrDrop text={idleLine} />}
              {subjectLine !== "" && (
                <>
                  <Stack
                    direction="row"
                    spacing={0.75}
                    sx={{ alignItems: "center", minWidth: 0, flex: 1 }}
                  >
                    <StateMark state={subjectMark} />
                    {subjectChamp && (
                      <ChampFace
                        champ={subjectChamp}
                        name={rosterRowOf(subjectChamp, heroOf).name ?? ""}
                        // The entry's team, if it is one (Saved | Now).
                        source={memberSource(subjectTeam, subjectChamp)}
                      >
                        <ChampAvatar
                          champ={rosterRowOf(subjectChamp, heroOf)}
                          size={CONTROLS.queueRail.avatar}
                        />
                      </ChampFace>
                    )}
                    <MeasuredHover label={plainName(subjectLine)}>
                      {(ref) => (
                        <Typography
                          ref={ref}
                          variant="hint"
                          noWrap
                          sx={{ ...NAME_SX, fontWeight: 600 }}
                        >
                          {nameMarks(subjectLine)}
                        </Typography>
                      )}
                    </MeasuredHover>
                  </Stack>
                </>
              )}
            </NowLine>
            {/* With nothing running each
                reading row is its label and "—", from the left — the rows
                stay, so a run starting moves nothing. */}
            {!active && (
              <Stack spacing={0.25}>
                <LinearProgress
                  variant="determinate"
                  value={0}
                  sx={{ opacity: CONTROLS.queueRail.quietOpacity }}
                />
                <NowLine reading>
                  <TruncatedText variant="hint" text={t("queue.npStageIdle", { n: IDLE })} />
                  <InfoTip tip={<StageTip />} />
                </NowLine>
                <NowLine>
                  <TruncatedText variant="hint" text={t("queue.npTimeIdle", { time: IDLE })} />
                </NowLine>
                <NowLine>
                  <Stack direction="row" sx={{ gap: CONTROLS.gap.section, minWidth: 0 }}>
                    <TruncatedText variant="hint" text={t("queue.npEvaluated", { n: IDLE })} />
                    <TruncatedText variant="hint" text={t("queue.npGain", { ago: IDLE })} />
                  </Stack>
                </NowLine>
              </Stack>
            )}
            {active && (
              <Box sx={{ position: "relative" }}>
                <Stack spacing={0.25}>
                  {/* 2 · every stage reports its own 0..100; the bar shows the
                stage's HIGH-WATER mark and restarts as the stage advances.
                Frozen where it stood while parked or stopped. */}
                  <LinearProgress
                    variant={
                      w.live && !w.paused && !readout.progress ? "indeterminate" : "determinate"
                    }
                    value={active ? barValue : 0}
                    sx={{
                      ...(!w.live || w.paused
                        ? { opacity: CONTROLS.queueRail.quietOpacity }
                        : null),
                    }}
                  />
                  {/* 3 · THE READING and its stage: "% settled" answers "how much
                longer", so it leads at the card's one display size. */}
                  <NowLine reading>
                    <Typography variant="reading" sx={TABULAR}>
                      {active ? settledText : IDLE}
                    </Typography>
                    {/* The ⓘ sits BESIDE the stage words, not inside them: the words
                  unroll on their own hover when cut, and a tip inside cut text
                  would be a plate inside a plate. */}
                    <Stack direction="row" sx={{ alignItems: "center", minWidth: 0 }}>
                      <TruncatedText
                        variant="hint"
                        sx={{ textAlign: "right" }}
                        text={
                          active
                            ? t("queue.npStage", {
                                n: stageOf.step,
                                all: STAGE_COUNT,
                                label: t(stageOf.label),
                              })
                            : t("queue.npStage", { n: IDLE, all: STAGE_COUNT, label: IDLE })
                        }
                      />
                      <InfoTip tip={<StageTip />} />
                    </Stack>
                  </NowLine>
                  {/* 4 · the reading's caption — the rate, or
                "parked", or "stopped" — and the subject's search clock. */}
                  <NowLine>
                    <MeasuredHover label={active ? captionLeft : IDLE}>
                      {(ref) => (
                        <Typography ref={ref} variant="hint" noWrap sx={{ ...NAME_SX, ...TABULAR }}>
                          {active ? captionLeft : IDLE}
                        </Typography>
                      )}
                    </MeasuredHover>
                    <TruncatedText
                      variant="hint"
                      sx={{ flexShrink: 0, ...TABULAR }}
                      text={active ? elapsedText : IDLE}
                    />
                  </NowLine>
                  {/* 5 · the counters: how much was looked at, and when the best
                build last improved — amber once more time mostly proves
                nothing better exists. */}
                  <NowLine>
                    <TruncatedText
                      variant="hint"
                      sx={TABULAR}
                      text={active ? evaluatedText : t("queue.npEvaluated", { n: IDLE })}
                    />
                    <TruncatedText
                      variant="hint"
                      sx={{
                        flexShrink: 0,
                        ...TABULAR,
                        color: w.live && w.converged ? "warning.main" : undefined,
                      }}
                      text={active ? gainText : t("queue.npGain", { ago: IDLE })}
                    />
                  </NowLine>
                </Stack>
              </Box>
            )}
          </Stack>
        )}
        {/* THE MESSAGE LINE, in both frames — see `message`. A hover carries
            the whole of it; the line itself never wraps. */}
        <NowLine>
          <Explainer tip={messageHover}>
            <Typography
              variant="hint"
              noWrap
              sx={{
                minWidth: 0,
                flex: 1,
                color: session.skippedEquips.length > 0 ? "warning.main" : undefined,
              }}
            >
              {message === "" ? " " : message}
            </Typography>
          </Explainer>
        </NowLine>
        {/* THE GROUPS — Solo, then each gear group, every one drawn even when it
            is empty (so a drop always has a target). One sortable list across
            all of them: an entry dragged onto a row of another group joins
            that group at that row. */}
        <Stack spacing={1}>
          <DndContext
            sensors={sensors}
            collisionDetection={SORTABLE_COLLISION}
            autoScroll={BOARD_AUTOSCROLL}
            onDragStart={() => setDragging(true)}
            onDragCancel={() => setDragging(false)}
            onDragEnd={onDragEnd}
          >
            <DropBin label={t("common.dropDelete")} takes={() => true} />
            {/* The row slides only within the queue; its ghost travels to
                the bar (clamped to the card, an
                entry could not be pulled out of it). */}
            <DragGhost
              label={(id) => {
                const e =
                  queue.entries.find((x) => x.id === id) ?? (draft?.id === id ? draft : null);
                return e ? entryLabel(e) : "";
              }}
            />
            <SortableContext
              items={(draft ? queueWithDraft(queue, draft).entries : queue.entries).map(
                (e) => e.id,
              )}
              strategy={verticalListSortingStrategy}
            >
              {[SOLO, ...queue.groups]
                // Solo is hidden while it is empty, except as a drop zone
                // while an entry is dragged: nothing else in the list moves
                // but the room it takes.
                .filter(
                  (group) =>
                    group !== SOLO ||
                    dragging ||
                    entriesOf(queue, SOLO).length > 0 ||
                    draft?.group === SOLO,
                )
                .map((group) => (
                  <GroupBlock
                    key={group}
                    group={group}
                    queue={queue}
                    draftHere={draft?.group === group}
                    teams={data.teams}
                    equipCount={group === SOLO ? 0 : groupTargets(group).length}
                    onEquipAll={() => setEquippingGroup(group)}
                    runningHere={
                      liveEntryId != null &&
                      queue.entries.some((e) => e.id === liveEntryId && e.group === group)
                    }
                  >
                    {isFlat(queue, group) && (
                      <FlatRows
                        group={group}
                        data={data}
                        heroOf={heroOf}
                        ctx={ctx}
                        session={session}
                        watch={w}
                        onShowResults={onShowResults}
                      />
                    )}
                    {(isFlat(queue, group) ? [] : entriesOf(queue, group)).map((entry) => (
                      <EntryRow
                        key={entry.id}
                        entry={entry}
                        data={data}
                        heroOf={heroOf}
                        ctx={ctx}
                        onEditTeam={onEditTeam}
                        onShowResults={onShowResults}
                        onEquip={setEquipping}
                        membersOpen={openTeams.has(entry.id)}
                        onToggleMembers={(all) => toggleMembers(entry.id, all)}
                        onMoveMember={onMoveMember}
                        session={session}
                        watch={w}
                        selected={entry.id === selectedId}
                      />
                    ))}
                    {/* The draft is the last row of ITS group and sorts like any
                      entry: a drop keeps it first, then moves it (`onDragEnd`). */}
                    {draft && draft.group === group && (
                      <EntryRow
                        key={draft.id}
                        entry={draft}
                        data={
                          draftTeam && draft.kind === "team"
                            ? {
                                ...data,
                                teams: {
                                  ...data.teams,
                                  teams: { ...data.teams.teams, [draft.teamId]: draftTeam },
                                },
                              }
                            : data
                        }
                        heroOf={heroOf}
                        ctx={ctx}
                        onEditTeam={onEditTeam}
                        onShowResults={onShowResults}
                        onEquip={setEquipping}
                        membersOpen={openTeams.has(draft.id)}
                        onToggleMembers={(all) => toggleMembers(draft.id, all)}
                        onMoveMember={onMoveMember}
                        session={session}
                        watch={w}
                        draft
                      />
                    )}
                  </GroupBlock>
                ))}
              {dragging && <NewGroupZone />}
            </SortableContext>
          </DndContext>
        </Stack>
      </Stack>
    </Card>
  );
}
