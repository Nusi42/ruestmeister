// The DECISION BOARD — the team's ONE team plan, edited as a sentence tree
// (team-wide + A1 + clipboard).
// Hosted as the team editor's "Battle plan" face. Three parts:
//   • a KIT RAIL of the whole TEAM's kits: per
//     champion a face and its skills as icon tiles — names wait in the hover —
//     plus the other skill priority kinds (from `NODE_KINDS`): drag into the tree, or
//     click. A face dims its kit on a press — and folds its skill priorities in the
//     tree to one thin "N skill priorities hidden" row, never disabling them — and
//     drags between two others to re-order the team;
//   • the TREE, each skill priority ONE line of chips (`ChoiceChip`) that never wraps,
//     dragged by its handle between siblings or into a THEN/ELSE lane. A
//     CAST is its OWNER's face (a duplicated champion's opens the copy menu:
//     any / 1st / 2nd — by current slot order), the skill's tile with its
//     slot ("A2" — the name waits in the hover), an arrow and the target; an
//     IF's condition reads DOWN its rails (`condChips.tsx`). A row's bin
//     waits for the pointer or the focus.
//   • an always-on PREVIEW: every rail face wears its unit's TURN METER
//     as a ring (the enemies in a row of their own), the rail tile the plan
//     WOULD play on the shown turn is lit (its hover says on whom), the fired
//     path lit in the tree, every chip explaining on hover what it evaluated
//     to. A face dragged onto a chip names that unit.
// The Moves card sits beside the tree (`BesideMoves`, laid out by the tab —
// the battle goal takes the tree's place there), its top level with the Skill priorities
// card's: a move played ahead resting under the pointer lights the skill priorities
// that chose it (`chosen`) — a ring of its own, apart from the fired path.
// The model and the evaluator are unchanged (plans.ts); the trace's
// `values`/`targets` are what the hovers read — nothing here recomputes.
//
// Keys mirror every gesture: Enter adds a skill priority below, Tab / Shift+Tab nests
// and unnests, Alt+↑/↓ moves, Delete removes (a branch that holds branches
// asks first), Space opens the focused chip; Ctrl+C/X/V cut, copy and paste
// the focused skill priority, right-click is the mouse twin, and a drag with Ctrl held
// drops a COPY.

import { useTheme } from "@mui/material/styles";
import { type ReactNode, memo, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDndContext,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import AddRounded from "@mui/icons-material/AddRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import BookmarkRounded from "@mui/icons-material/BookmarkRounded";
import EastRounded from "@mui/icons-material/EastRounded";
import FilterCenterFocusRounded from "@mui/icons-material/FilterCenterFocusRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import FiberManualRecordRounded from "@mui/icons-material/FiberManualRecordRounded";
import StopRounded from "@mui/icons-material/StopRounded";
import ViewWeekRounded from "@mui/icons-material/ViewWeekRounded";
import { api, type BattleUnit, type TargetSide } from "./api";
import { hasPlace, placeIsPvp } from "./fightPlace";
import { providers } from "./providers";
import { peekAccount } from "./optimizer/useAccount";
import {
  ChoiceChip,
  DragGrip,
  DropGap,
  Keyword,
  NotedHead,
  REVEALS_RULE_NOTE,
  RuleNote,
  SKILL_PRIORITY_TINT_VAR,
  RowBin,
  RowMore,
  useRowButtons,
  REVEALS_ON_ROW,
  ROW_REST,
  TruthDot,
  verdictKey,
  type Choice,
} from "./choiceChip";
import { clipLineKind, clipPut, clipTake, useClipKind, useCtrlHeld } from "./clipboard";
import {
  ValueMenuRow,
  AppDialog,
  NameField,
  Card,
  allRows,
  FlagTile,
  RowMenu,
  rowMenuProps,
  type MenuAt,
  useControlMenus,
  CountBadge,
  DriveMark,
  DriveOnceMark,
  FILL_HEIGHT,
  FLEX_FILL,
  FRAMED,
  HoverCard,
  DropBin,
  BinBadge,
  IconLabel,
  Explainer,
  TipContent,
  MenuHint,
  MenuRow,
  moveRows,
  boardRowKey,
  NumberField,
  PickMenu,
  PickMenuHeading,
  StatusBadge,
  runGroupSx,
  runLeadSx,
  runMiddleSx,
  runCaretSx,
  useConfirm,
  ClearAllButton,
  useEditLock,
  TruncatedText,
  hoverMarks,
  markName,
  nameMarks,
  FoldBar,
  Sheet,
  SCROLL_END,
  PHONE_GROWS,
  plainName,
} from "./components";
import { useBoxWidth } from "./responsive";
import {
  type BIN_DROP,
  BOARD_AUTOSCROLL,
  boardCollision,
  droppable,
  lockedSensors,
  useBoardDnd,
  type DropProps,
} from "./dnd";
import { gameRichText } from "./champIdentity";
import { PlanFaceTeamContext, usePlanFaceSource } from "./champTile";
import { ChampFace } from "./champFaceParts";
import type { FaceSource } from "./faceCard";
import { TeamSourceChip, type CopySources } from "./copyFromTeam";
import { seenEffects, type useFightPreview } from "./fightPreview";
import { manualMark } from "./pageManual";
import { PlanManualButton } from "./planManual";
import { GameIcon } from "./icons";
import { ChampOrderChips, type NamedCast } from "./namedChampPick";
import { Face } from "./moveList";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import {
  NEVER,
  chooseStop,
  chosenStop,
  startDrive,
  STOP_WORDS,
  stopDrive,
  stopParams,
  useDrive,
  useDriveGround,
  type DriveMode,
} from "./planDrive";
import { driveRunOptions, useApp, useBattleRun } from "./state";
import {
  fullName,
  isDead,
  skillDescription,
  skillName as corpusSkillName,
  tmPercent,
  turnOrder,
} from "./stats";
import { LIGHT_COLOR, lightUp, useArrivals } from "./arrival";
import { FallRow, fallsDown, RestMark, SpineMark, type Fall } from "./fall";
import { GLOW_ANIMATION, GLOW_KEYFRAMES, prefersStill, REDUCED_MOTION } from "./motion";
import {
  CONTROLS,
  DRAG_HANDLE_CLASS,
  NAMED_COND_COLOR,
  ROW_REVEAL_CLASS,
  PALETTE_VAR,
  withAlpha,
} from "./theme";
import { uid } from "./model";
import { useSessionState } from "./uiSession";
import {
  GroupChips,
  UnitMetricChips,
  rankDirChoices,
  rankDirWord,
  OffSwitch,
  SkillTile,
  bindUnitDrop,
  dropTerm,
  groupTip,
  kitSkillName,
  skillSlot,
  slotNamed,
  strandedIn,
  type CondCtx,
  type NamedCtx,
  type SubjectDrop,
  type TermDrag,
  type TermGapDrop,
} from "./condChips";
import { saveTemplateRow, useTemplateSaver } from "./condTemplateUi";
import {
  NODE_KINDS,
  champCopies,
  castsNowhere,
  namedTargetPool,
  champKey,
  champPickLabel,
  reasonText,
  countNodes,
  evaluatePlan,
  fieldedCopies,
  gapToIndex,
  insertNode,
  listAtPath,
  replaceListAtPath,
  liveSkill,
  moveNode,
  newA1Node,
  newCastForSide,
  sideAllows,
  targetFitsSide,
  nodeKindInfo,
  ordinal,
  rebindNodes,
  reassignIds,
  removeNode,
  sameChamp,
  seedMembers,
  seedPlan,
  STANDARD_KIT_SLOTS,
  targetLabel,
  teamPlanOf,
  walkNodes,
  findNode,
  skillPriorityNumbers,
  withOff,
  adoptNamed,
  findTerm,
  freshNamedName,
  freshGroupIds,
  groupOf,
  groupCondText,
  insertTerm,
  freshTermIds,
  isLineSkillPriority,
  mapPlanConds,
  lineGroups,
  nameGroup,
  countWithin,
  groupToName,
  termAlone,
  namedUses,
  newIfNode,
  elseIsIf,
  elseStands,
  ifOntoSkillPriority,
  onlySkillPriorityOf,
  newInLine,
  withLine,
  newWhenLine,
  freshLineIds,
  skillPriorityIntoIf,
  withNote,
  wrapsInIf,
  planConds,
  refsIn,
  removeNamed,
  removeTerm,
  type CondRef,
  type CondTerm,
  type NamedCond,
  type SkillPriorityLine,
  type ChampRef,
  type Cond,
  type CondGroup,
  type EvalInput,
  type EvalTrace,
  type FieldedTeam,
  type NodePath,
  type PlanNode,
  type PlanSkill,
  type TargetPolicy,
  type MetricRef,
  rankLabel,
  targetCond,
  condLabel,
  type DriveStop,
  type TeamPlan,
  planIds,
  LOWEST_HP,
  AIMS,
} from "./plans";
import { SKILL_SLOTS, heldByTeam, kitOf, planSkillIndex, useKits, useSkillTexts } from "./kits";
import { useStandingFilter } from "./spentUnits";
import { MenuIcon } from "./menuIcons";

// -------------------------------- drag data ----------------------------------

/** A rail FACE in flight. It carries up to two things, and where it lands
 *  says which one is meant: `unit` (the face's unit on the previewed board)
 *  binds a subject or target CHIP, `member` (its place in the team; null for
 *  an enemy or a locked team) re-orders the team between two other faces. */
type FaceDrag = {
  kind: "face";
  side: "ally" | "enemy";
  member: number | null;
  unit: BattleUnit | null;
  label: string;
};

/** A named condition's tile from the sidebar: it lands as one line in any
 *  rail, or as an IF on a skill priority. */
type NamedDrag = { kind: "named"; id: string; label: string };

type DragData =
  | { kind: "node"; id: string }
  /** A rail tile. The IF tile (`line`) also lands ON a skill priority, as its IF line. */
  | { kind: "new"; create: () => PlanNode; label: string; line?: true }
  /** The rail's IN tile: it lands only on a skill priority, as its IN … IF line. */
  | { kind: "inLine"; label: string }
  /** A skill priority's own IF or IN … IF line, whole: onto another skill priority it moves
   *  there (Ctrl copies), onto the bar it goes. */
  | { kind: "line"; id: string; skillPriorityId: string; label: string }
  /** A rail target tile: it lands only on a cast's target chip, as its
   *  target. */
  | { kind: "target"; target: TargetPolicy; label: string }
  | FaceDrag
  | TermDrag
  | NamedDrag;

/** Where a drag may land: a GAP in a list (before `index`) takes a skill priority, a
 *  CHIP takes a unit (a cast's target; a condition's subject or value), a
 *  FACE gap (before member `index`) takes a member, a TERM gap of a
 *  condition's rail takes a term of that condition. Each zone is a target
 *  only while its own kind of drag is in flight, so a face can never fall
 *  into the tree, a skill tile between two faces, nor a term among the skill priorities. */
type DropData =
  | { zone: "gap"; path: NodePath; index: number }
  /** A cast's target chip; `side` = its skill's legal side (null =
   *  unknown, A1), what a target tile or a condition dropped on it is
   *  checked against. */
  | { zone: "chip"; accept: "target"; id: string; side: TargetSide | null }
  | SubjectDrop
  | TermGapDrop
  | { zone: "face"; index: number }
  /** The drop-to-delete bar (`DropBin`), while a skill priority or a condition from
   *  the tree is in flight. */
  | typeof BIN_DROP
  /** A cast, A1 or AUTO row: a condition or a named one lands as its IF,
   *  the rail's IF / IN tile as a fresh line, the IF block around it alone
   *  as its IF (`skillPriorityTakes`). */
  | { zone: "step"; id: string };

/** A drag that a cast's target chip takes as a TARGET: a rail target tile,
 *  or a condition line, which becomes "a unit that fits this IF". */
function aimsAt(d: DragData | null): boolean {
  return d?.kind === "target" || d?.kind === "term";
}

/** The target `drag` makes of the target `now` of a cast whose skill aims at
 *  `side` — or null when it cannot aim there. A condition joins the IF of a
 *  "fits an IF" on the side the skill can reach, keeping how it picks. */
function aimedTarget(
  drag: DragData,
  term: CondTerm | null,
  now: TargetPolicy,
  side: TargetSide | null,
): TargetPolicy | null {
  if (drag.kind === "target") return targetFitsSide(drag.target, side) ? drag.target : null;
  if (drag.kind !== "term" || !term) return null;
  const ok = sideAllows(side);
  const aim = ok.enemy ? "enemy" : ok.ally ? "ally" : null;
  if (!aim) return null;
  const kept = now.t === "where" && now.side === aim ? now : null;
  const cond = kept?.cond
    ? { ...kept.cond, terms: [...kept.cond.terms, term] }
    : term.t === "group"
      ? withOff(term, false)
      : groupOf([term]);
  return { t: "where", side: aim, cond, ...(kept?.by && { by: kept.by }) };
}

/** A drag that carries a CONDITION — what opens the rails' gaps and makes a
 *  skill priority row a place to land. */
function carriesCond(d: DragData | null): d is TermDrag | NamedDrag {
  return d?.kind === "term" || d?.kind === "named";
}

/** What the rails read as a term in flight: a named tile opens every gap
 *  and sits in no rail of its own. */
function termDragOf(d: DragData | null): CondCtx["termDrag"] {
  return d?.kind === "term" ? d : d?.kind === "named" ? { id: `named:${d.id}`, rootId: "" } : null;
}

/** Whether skill priority `node` of `plan` takes the drag in flight dropped ON it: a
 *  condition, the rail's IF or IN tile, or the IF block whose one skill priority it is
 *  (`onlySkillPriorityOf`). */
function skillPriorityTakes(d: DragData | null, node: PlanNode, plan: PlanNode[]): boolean {
  if (!d || !isLineSkillPriority(node)) return false;
  if (carriesCond(d) || d.kind === "inLine" || (d.kind === "new" && d.line)) return true;
  if (d.kind === "line") return d.skillPriorityId !== node.id;
  if (d.kind !== "node") return false;
  const src = findNode(plan, d.id);
  return src != null && onlySkillPriorityOf(src)?.id === node.id;
}

/** A drag that would put a SKILL PRIORITY somewhere — what opens the tree's gaps. */
function carriesSkillPriority(d: DragData | null): boolean {
  return d?.kind === "node" || d?.kind === "new";
}

/** A drag that carries a UNIT — what lights the subject and target chips. */
function carriesUnit(d: DragData | null): boolean {
  return d?.kind === "face" && d.unit != null;
}

/** Marks an IF block's head row (keyword, truth dot, bin). */
const IF_HEAD = "plan-if-head";

function pathKey(path: NodePath): string {
  return path.map((s) => `${s.parentId}/${s.branch}`).join(">") || "root";
}

// ------------------------------- team members --------------------------------

/** One champion of the team as the kit rail sees them: each fielded copy its
 *  own row (a twin's skill priorities are set per copy), bench champions their own, and
 *  last the members not on this account — shown, never re-ordered or added. */
type Member = {
  type_id: number;
  name: string;
  /** Which copy, when the field holds more than one of this champion (1-based,
   *  slot order — the cast's own `nth`). */
  nth?: number;
  /** The owned copy a fielded slot means (`FieldSlot.hero_id`) — whose gear
   *  the face's hover shows. */
  hero_id?: number | null;
  where: "field" | "bench" | "absent";
  /** Where this member stands among the team's members (the field, then the
   *  pool) — what a re-order from the rail moves. */
  first: number;
  kit: PlanSkill[];
};

function teamMembers(fieldedTeam: FieldedTeam, kits: (typeId: number) => PlanSkill[]): Member[] {
  const seen = new Map<string, Member>();
  const fielded = (typeId: number) => fieldedCopies(fieldedTeam, typeId);
  const nthOf = new Map<string, number>();
  for (const [i, s] of fieldedTeam.slots.entries()) {
    const k = champKey(s.type_id);
    const n = (nthOf.get(k) ?? 0) + 1;
    nthOf.set(k, n);
    const nth = fielded(s.type_id) > 1 ? n : undefined;
    seen.set(memberKey(s.type_id, nth), {
      type_id: s.type_id,
      name: s.name,
      nth,
      hero_id: s.hero_id,
      where: "field",
      first: i,
      kit: kits(s.type_id),
    });
  }
  for (const [i, b] of fieldedTeam.bench.entries()) {
    const k = champKey(b.type_id);
    if (!seen.has(k))
      seen.set(k, {
        type_id: b.type_id,
        name: b.name,
        where: "bench",
        first: fieldedTeam.slots.length + i,
        kit: kits(b.type_id),
      });
  }
  // A second copy of a kind already here adds no kit worth showing twice.
  for (const a of fieldedTeam.absent) {
    const k = champKey(a.type_id);
    if (!seen.has(k))
      seen.set(k, {
        type_id: a.type_id,
        name: a.name,
        where: "absent",
        first: -1,
        kit: kits(a.type_id),
      });
  }
  return [...seen.values()];
}

/** A rail member's key: the champion, and which copy when the field holds
 *  twins — what hides a kit, and what a cast folds under. */
function memberKey(typeId: number, nth?: number): string {
  return nth ? `${champKey(typeId)}#${nth}` : champKey(typeId);
}

/** Which side a skill may be cast on, as a catalog KEY — a module table
 *  holds keys, translated where the row renders. `null`/`undefined` is the
 *  corpus not having answered yet, which is its own sentence. */
const SIDE_KEY: Record<TargetSide, I18nKey> = {
  ally: "plan.skill.targetsAlly",
  deadAlly: "plan.skill.targetsDeadAlly",
  anyAlly: "plan.skill.targetsAnyAlly",
  selfcast: "plan.skill.selfcast",
  enemy: "plan.skill.targetsEnemy",
};

function sideKey(side: TargetSide | null | undefined): I18nKey {
  return side ? SIDE_KEY[side] : "plan.skill.sideUnknown";
}

/** WHICH form a skill of a two-form kit (a Mythical's) belongs to, as a
 *  catalog KEY; null for a one-form kit. Both forms number their skills A1…
 *  as the game does, so a hover says the form in words
 *  — the id never carries it. */
function formKeyOf(kit: PlanSkill[], index: number): I18nKey | null {
  if (!kit.some((s) => s.form === 2) || !kit[index]) return null;
  return kit[index].form === 2 ? "plan.palette.secondForm" : "plan.palette.firstForm";
}

// ---------------------------------- board ------------------------------------

// ---- apply (half-auto, the whole team) ----

/** Driving the plan in the running battle: armed for one turn, or running
 *  until stopped or until a stop of its own (`planDrive`). */
export type PlanApply = {
  mode: DriveMode;
  /** What ▶ drives to: the running drive's stop, else this team's chosen one. */
  stop: DriveStop;
  /** Sets what ▶ drives to. Drives nothing. */
  choose: (stop: DriveStop) => void;
  /** Arms. */
  start: (mode: "once" | "run", stop?: DriveStop) => void;
  halt: () => void;
  /** Why Drive can do nothing now (no battle and no picker, or a run is
   *  playing) — dimmed with these words; undefined while it can. */
  deadWhy?: string;
  /** No battle yet, a picker open: Drive starts the battle first. */
  starts: boolean;
  log: string[];
};

/** The TAB's, not the plan face's — and the drive itself is not even the
 *  tab's (`planDrive`): a plan that is driving a live battle must neither stop
 *  nor lose its Stop button because of where the user is looking. */
export function usePlanApply(
  fieldedTeam: FieldedTeam,
  pv: ReturnType<typeof useFightPreview>,
): PlanApply {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  const drive = useDrive();
  const ground = useDriveGround(drive.mode !== "off");
  const confirm = useConfirm();
  const { startBattleRun } = useApp();
  const { battleRun, battleRunPaused } = useBattleRun();
  const runPlaying = battleRun != null && !battleRun.done;
  // DEAD WHEN IT CAN DO NOTHING SENSIBLE: a run
  // already presses every turn — unless it is PAUSED, when Drive steps the
  // turn it waits at and Resume hands back. With no
  // battle and no picker, Drive opens the team's place; a team with none
  // has nothing to start. An unread ground is not a reason.
  const deadWhy =
    runPlaying && !battleRunPaused
      ? t("battleRun.busy")
      : ground === "none" && !hasPlace(fieldedTeam.place)
        ? t("plan.apply.noGround")
        : undefined;
  const starts = ground === "picker" || ground === "none";
  const teamRef = useRef(fieldedTeam);
  // `reload` is rebuilt whenever the preview key moves, and a drive does not
  // restart on that — so the end of one reads the CURRENT one through a ref,
  // the same way the drive reads the plan.
  const reloadRef = useRef(pv.reload);
  const previewRef = useRef(pv.preview);
  useEffect(() => {
    teamRef.current = fieldedTeam;
    reloadRef.current = pv.reload;
    previewRef.current = pv.preview;
  });
  const mine = drive.teamId === fieldedTeam.id;
  // The turns just played moved the battle on, but nothing in the preview's
  // key changed — so the board would keep showing the snapshot from BEFORE
  // them, naming the champion who has already acted as the one acting. Only
  // a live preview can show the result of a live turn.
  const endedRef = useRef(drive.ended);
  useEffect(() => {
    if (drive.ended === endedRef.current) return;
    endedRef.current = drive.ended;
    if (mine && previewRef.current === "live") void reloadRef.current();
  }, [drive.ended, mine]);
  // One object until something in it moves: the plan tree is memoized on it,
  // and a fresh one per render redrew the whole tree on every app poll.
  const teamId = fieldedTeam.id;
  const stop = drive.mode === "run" ? drive.stop : chosenStop(teamId);
  return useMemo<PlanApply>(
    () => ({
      mode: drive.mode,
      stop,
      choose: (s) => chooseStop(teamId, s),
      start: (mode, s) => {
        void (async () => {
          // A picker holding other champions is the user's set-up: asked
          // before this team takes their place.
          if (ground === "picker" && !(await pickerHolds(teamRef.current))) {
            const ok = await confirm({
              title: t("plan.apply.replaceTitle"),
              detail: t("plan.apply.replaceDetail"),
              action: t("plan.apply.replace"),
            });
            if (!ok) return;
          }
          startDrive({
            teamId,
            team: () => teamRef.current,
            mode,
            stop: s,
            t,
            startRun: (useHere) => void startBattleRun(teamRef.current, driveRunOptions(useHere)),
          });
        })();
      },
      halt: stopDrive,
      deadWhy,
      starts,
      log: mine ? drive.log : NO_LOG,
    }),
    [
      drive.mode,
      drive.log,
      stop,
      teamId,
      mine,
      t,
      deadWhy,
      starts,
      ground,
      confirm,
      startBattleRun,
    ],
  );
}

const NO_LOG: PlanApply["log"] = [];

/** Whether the open picker holds this team's champions (or nobody) — so
 *  fielding the team there replaces nothing the user set up. By kind: a
 *  team's slot names an owned copy only once the question arose. */
async function pickerHolds(team: Pick<FieldedTeam, "slots">): Promise<boolean> {
  const ids = (await api.pickerSquad().catch(() => null)) ?? [];
  if (!ids.length) return true;
  const typeOf = new Map((peekAccount()?.champions ?? []).map((c) => [c.id, c.typeId]));
  return heldByTeam(
    ids.map((id) => typeOf.get(id) ?? -1),
    team.slots,
  );
}

/** The number a stop with one starts at, the first time it is picked. */
const STOP_N_START = { battleTurn: 10, enemyTurn: 3 };

/** The arming buttons — or, once armed, what is armed and the way to stop it. */
export function PlanApplyControls({ apply }: { apply: PlanApply }) {
  const t = useT();
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  // The numbers of the stops NOT chosen; the chosen one's is the stop's own,
  // so a stop chosen elsewhere (`game.drive`) shows its number here too.
  const [nums, setNums] = useState(STOP_N_START);
  const numOf = (k: keyof typeof STOP_N_START) =>
    apply.stop.k === k && "n" in apply.stop ? apply.stop.n : nums[k];
  const stops: DriveStop[] = [
    NEVER,
    { k: "enemy" },
    { k: "battleTurn", n: numOf("battleTurn") },
    { k: "enemyTurn", n: numOf("enemyTurn") },
  ];
  // The menu CHOOSES the stop; the Drive press drives to it (a row that
  // drove on click left a typed number unchosen, and the press then drove to
  // the old stop).
  const pick = (stop: DriveStop) => {
    setMenuAt(null);
    apply.choose(stop);
  };
  // THE PRESS WEARS ITS STOP: nobody could tell the
  // menu set up the button — the stop lived in the hover alone, and a pick
  // changed nothing on screen. Now its words ARE the stop, and they glow once
  // when a pick changed them, after the menu has closed so the glow is seen.
  // Adjusted during render (React's pattern for it), like `flashAt`.
  const stopKey = `${apply.stop.k}:${"n" in apply.stop ? apply.stop.n : ""}`;
  const [seenStop, setSeenStop] = useState(stopKey);
  const [glow, setGlow] = useState(0);
  if (menuAt == null && seenStop !== stopKey) {
    setSeenStop(stopKey);
    setGlow((g) => g + 1);
  }
  const words = STOP_WORDS[apply.stop.k];
  const params = stopParams(apply.stop, t);
  return apply.mode === "off" ? (
    <>
      {/* One FILLED group, one steering-wheel family: these make the GAME
          cast — they start something that keeps running, so they are a Go
          like Play, but wear neither Play's ▶ nor
          play-ahead's. Two arming choices stay two presses; the
          ▾ belongs to the worded one, whose stop it sets. */}
      <Box sx={runGroupSx()}>
        <IconLabel
          label={t("plan.apply.once")}
          detail={apply.deadWhy ?? t(apply.starts ? "plan.apply.startsTip" : "plan.apply.onceTip")}
        >
          <Button
            variant="primary"
            disabled={apply.deadWhy != null}
            aria-label={t("plan.apply.once")}
            onClick={() => apply.start("once")}
            sx={runLeadSx()}
          >
            <DriveOnceMark />
          </Button>
        </IconLabel>
        <IconLabel
          label={t(words.run, params)}
          detail={apply.deadWhy ?? t(apply.starts ? "plan.apply.startsTip" : "plan.apply.runHint")}
        >
          <Button
            key={glow}
            variant="primary"
            disabled={apply.deadWhy != null}
            aria-label={t(words.run, params)}
            {...manualMark("manual.teams.plan.driveMid")}
            startIcon={<DriveMark />}
            onClick={() => apply.start("run", apply.stop)}
            sx={{
              ...runMiddleSx(),
              width: CONTROLS.slots.planDriveFace,
              justifyContent: "flex-start",
              ...(glow > 0 && {
                ...GLOW_KEYFRAMES,
                animation: GLOW_ANIMATION,
                [REDUCED_MOTION]: { animation: "none" },
              }),
            }}
          >
            {/* A marked name is the button's own blue, unreadable on it. */}
            <Box
              component="span"
              sx={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                "& > span": { color: "inherit" },
              }}
            >
              {hoverMarks(t(words.face, params))}
            </Box>
          </Button>
        </IconLabel>
        <IconLabel
          label={t("plan.apply.pick")}
          detail={t("plan.apply.pickTip", { drive: t(words.run, params) })}
        >
          <Button
            aria-label={t("plan.apply.pick")}
            variant="primary"
            aria-haspopup="menu"
            onClick={(e) => setMenuAt(e.currentTarget)}
            sx={runCaretSx()}
          >
            <ArrowDropDownRounded fontSize="small" />
          </Button>
        </IconLabel>
      </Box>
      <PickMenu
        anchorEl={menuAt}
        open={menuAt != null}
        onClose={() => setMenuAt(null)}
        rowCount={stops.length}
        width={CONTROLS.slots.planDriveMenu}
      >
        {/* The heading begins the sentence each row ends ("Driving stops ·
            after an enemy's turn"): the rows are SETTINGS of the press, and
            the mark says which one it holds. */}
        <PickMenuHeading>{t("plan.apply.stopsHeading")}</PickMenuHeading>
        {stops.map((s) => (
          <ValueMenuRow
            key={s.k}
            label={t(STOP_WORDS[s.k].row, stopParams(s, t))}
            detail={t(STOP_WORDS[s.k].tip, stopParams(s, t))}
            selected={s.k === apply.stop.k}
            onClick={() => pick(s)}
            trailing={
              "n" in s ? (
                // The field is part of the row, not a press of it: typing in
                // it chooses the row, Enter closes the menu, and the menu's
                // own keys (type-to-find) never see what is typed.
                <Box
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") pick(s);
                    else if (e.key !== "Escape") e.stopPropagation();
                  }}
                >
                  <NumberField
                    value={s.n}
                    onChange={(raw) => {
                      const n = Math.floor(Number(raw));
                      if (!Number.isFinite(n) || n < 1) return;
                      setNums((v) => ({ ...v, [s.k]: n }));
                      apply.choose({ k: s.k, n });
                    }}
                  />
                </Box>
              ) : undefined
            }
          />
        ))}
      </PickMenu>
    </>
  ) : (
    // STOP TAKES THE GROUP'S OWN BOX: the wheel, the
    // worded press and the caret together — so arming moves nothing, and the
    // press that stops it is where the press that started it was. Its word is
    // Stop; a drive of more than one turn says where it goes, and the last
    // thing it did, in the hover.
    <Explainer
      wrap
      tip={
        apply.mode === "run" ? (
          <TipContent lead={t(words.badge, params)} note={apply.log[apply.log.length - 1]} />
        ) : undefined
      }
    >
      <Button
        variant="destructive"
        startIcon={<StopRounded />}
        onClick={apply.halt}
        sx={{ width: CONTROLS.caretSlot * 2 + CONTROLS.slots.planDriveFace }}
      >
        {t("plan.apply.stop")}
      </Button>
    </Explainer>
  );
}

/** "Copy from team…" — ONE chip for both things a plan can take from
 *  another team (it was two chips): its whole plan
 *  (the skill priorities, re-bound to this team's own copies of each champion, with the
 *  named conditions they use), or only its named conditions (added; a name
 *  this team already has takes the other team's lines — `adoptNamed`: the
 *  source wins). A row copies the whole plan; its button only the named
 *  conditions — a team with no plan offers those on the row itself. */
export function PlanCopyChip({
  fieldedTeam,
  sources,
  onChange,
}: {
  fieldedTeam: FieldedTeam;
  sources: CopySources;
  onChange: (patch: Partial<FieldedTeam>) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const copyPlan = async (src: FieldedTeam) => {
    if (
      fieldedTeam.plan.length > 0 &&
      !(await confirm({
        title: t("plan.copy.confirmTitle"),
        detail: t("plan.copy.confirmDetail", { name: src.name }),
        action: t("plan.copy.confirmAction"),
      }))
    )
      return;
    const used = new Set(planConds(src.plan).flatMap((g) => [...refsIn(g)]));
    const { named, remap } = adoptNamed(fieldedTeam.named, src.named, used);
    const nodes = reassignIds(
      rebindNodes(structuredClone(src.plan), (t) => fieldedCopies(fieldedTeam, t)),
    );
    onChange({ plan: mapPlanConds(nodes, remap), named });
  };
  const copyNamed = async (src: FieldedTeam) => {
    if (
      fieldedTeam.named.length > 0 &&
      !(await confirm({
        title: t("named.copy.confirmTitle"),
        detail: t("named.copy.confirmDetail"),
        action: t("plan.copy.confirmAction"),
      }))
    )
      return;
    onChange({ named: adoptNamed(fieldedTeam.named, src.named).named });
  };
  return (
    <TeamSourceChip
      sources={sources}
      from={sources.doc.fieldedTeams.filter(
        (l) => l.id !== fieldedTeam.id && (l.plan.length > 0 || l.named.length > 0),
      )}
      ariaLabel={t("plan.copy.chipAria")}
      label={t("plan.copy.chip")}
      tip={t("plan.copy.tip")}
      onPick={(src) => void (src.plan.length > 0 ? copyPlan(src) : copyNamed(src))}
      rowExtra={(src, close) => ({
        reason:
          src.plan.length > 0
            ? t("plan.copy.skillPriorityCount", { n: countNodes(src.plan) })
            : t("named.copy.count", { n: src.named.length }),
        actions:
          src.plan.length > 0 && src.named.length > 0
            ? [
                {
                  icon: <BookmarkRounded fontSize="small" />,
                  label: t("named.copy.only"),
                  detail: t("named.copy.count", { n: src.named.length }),
                  onClick: () => {
                    close();
                    void copyNamed(src);
                  },
                },
              ]
            : undefined,
      })}
    />
  );
}

/** A named condition in the kit sidebar: its name and how many lines use
 *  it. It drags into any rail (one line) or onto a skill priority (its IF); a click
 *  opens its editor. */
function NamedTile({
  n,
  uses,
  list,
  onEdit,
}: {
  n: NamedCond;
  uses: number;
  list: readonly NamedCond[];
  onEdit: () => void;
}) {
  const t = useT();
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: `named:${n.id}`,
    data: { kind: "named", id: n.id, label: n.name } satisfies DragData,
  });
  return (
    <HoverCard
      placement="right"
      content={
        <Stack>
          <Typography variant="heading">{n.name}</Typography>
          <Typography variant="hint">{groupCondText(t, n.cond, list)}</Typography>
          <Typography variant="hint">{t("named.uses", { n: uses })}</Typography>
          <Typography variant="hint">{t("named.tileTip")}</Typography>
          <Typography variant="hint">{t("named.tileClick")}</Typography>
        </Stack>
      }
    >
      <Box
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        className={DRAG_HANDLE_CLASS}
        role="button"
        aria-label={t("named.chipAria", { name: n.name })}
        data-testid="named-tile"
        onClick={onEdit}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEdit();
        }}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: CONTROLS.gap.wrap,
          minWidth: 0,
          height: CONTROLS.plans.skillTile.row,
          px: CONTROLS.pad.dense,
          boxSizing: "border-box",
          cursor: "grab",
          touchAction: "none",
          userSelect: "none",
          border: CONTROLS.hairline,
          borderColor: NAMED_COND_COLOR,
          borderRadius: CONTROLS.badgeRadius,
          bgcolor: "background.default",
        }}
      >
        <BookmarkRounded sx={{ fontSize: CONTROLS.actionGlyph, color: NAMED_COND_COLOR }} />
        <Typography variant="hint" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {n.name}
        </Typography>
        <CountBadge label={uses} />
      </Box>
    </HoverCard>
  );
}

/**
 * A named condition's editor: its name, how many lines use it, and its lines
 * in the same rails every condition has. It edits a DRAFT: nothing reaches
 * the team until Save, and Cancel leaves the team as it was. Save writes the
 * draft into every line using it — or, for a new one, adds it, and a group
 * being named only then gives up its place to the line that stands for it.
 * Deleting an existing one asks first, and each line that used it gets its
 * lines written out (`removeNamed`), so nothing the team does changes.
 */
function NamedDialog({
  draft,
  uses,
  ctx,
  onDraft,
  onSave,
  onCancel,
  onDelete,
}: {
  draft: NamedCond;
  uses: number;
  ctx: CondCtx;
  onDraft: (next: NamedCond) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Absent = a new one, nothing to delete yet. */
  onDelete?: () => void;
}) {
  const t = useT();
  const lock = useEditLock();
  // The field holds what is typed, empty included; the draft takes only a
  // real name, so Save never writes a blank one.
  const [name, setName] = useState(draft.name);
  return (
    <AppDialog
      open
      onClose={onCancel}
      title={t("named.dialogTitle")}
      size="form"
      action={{ label: t("common.save"), onClick: onSave }}
      secondaryActions={
        onDelete && (
          <Explainer wrap tip={lock}>
            <Button color="error" disabled={lock != null} onClick={onDelete}>
              {t("named.delete")}
            </Button>
          </Explainer>
        )
      }
      footerHint={t("named.editsAll")}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {lock != null ? (
          <TextField
            label={t("named.nameField")}
            value={draft.name}
            slotProps={{ htmlInput: { readOnly: true } }}
            sx={{ mt: CONTROLS.dialog.bodyTop }}
          />
        ) : (
          <NameField
            kind="condition"
            autoFocus
            label={t("named.nameField")}
            value={name}
            onChange={(raw) => {
              setName(raw);
              if (raw.trim()) onDraft({ ...draft, name: raw.trim() });
            }}
            // The label floats above the field's top edge: room for it
            // (it was cut off by the dialog's body before).
            sx={{ mt: CONTROLS.dialog.bodyTop }}
          />
        )}
        <Typography variant="hint">{t("named.uses", { n: uses })}</Typography>
        <GroupChips
          group={draft.cond}
          onChange={(cond) => onDraft({ ...draft, cond })}
          // Its own lines are read wherever it is used, so they wear no dots;
          // here they are read whole, so a long line wraps rather than cuts.
          ctx={{ ...ctx, trace: null, wrap: true }}
        />
      </Stack>
    </AppDialog>
  );
}

/**
 * A plan with NOTHING in it: one press writes a first draft (`seedPlan`), and
 * the line under it still names the by-hand ways.
 * It never asks — an empty plan has nothing to lose — and it hides when the
 * seed would be empty (no kits in yet).
 */
function EmptyPlan({
  fieldedTeam,
  kits,
  onChange,
}: {
  fieldedTeam: FieldedTeam;
  kits: (typeId: number) => PlanSkill[];
  onChange: (patch: Partial<FieldedTeam>) => void;
}) {
  const t = useT();
  const lock = useEditLock();
  const seeded = useMemo(
    () => seedPlan(fieldedTeam.place, seedMembers(fieldedTeam), kits),
    [fieldedTeam, kits],
  );
  return (
    <Stack sx={{ p: CONTROLS.pad.tight, alignItems: "flex-start" }} spacing={CONTROLS.gap.wrap}>
      {seeded.length > 0 && (
        <Explainer wrap tip={lock ?? t("plan.seed.tip", keywordSlots(t))}>
          <Button
            variant="primary"
            disabled={lock != null}
            onClick={() => onChange({ plan: seeded })}
          >
            {t("plan.seed.button")}
          </Button>
        </Explainer>
      )}
      <Typography variant="hint">{t("plan.skillPriorities.emptyRoot")}</Typography>
    </Stack>
  );
}

/**
 * The plan — or the battle goal — BESIDE what it would play
 * (layout B1): cause and effect in one glance while a skill priority is edited. ALWAYS
 * beside, and as tall as the tab has room: nothing
 * ever stands below these cards, so the row takes the height that is left
 * and every card in it scrolls ITSELF — the kit rail, the skill priorities (or the
 * battle goal), the move list. The plan takes all the spare width, the card keeps
 * the move list's own; a window too narrow for the plan's floor
 * (`besideMin`) scrolls the row SIDEWAYS, as the Battle page's board does,
 * rather than dropping the card under a tree of any height. A tree row never
 * wraps (one line each, chips ellipse): a row that wrapped was re-measured
 * by dnd-kit mid-drag and a skill priority dropped on nothing (the hazard
 * `railModifiers` in dnd.ts describes). The toolbar stands ABOVE the row and
 * the tree's column opens with the Skill priorities card, so the three tops — rail,
 * Skill priorities, Moves — are one line. The row is the TAB's:
 * the Moves card stays where it is, mounted, while the skill priorities and the battle goal
 * take turns beside it.
 */
export function BesideMoves({
  children,
  aside,
  narrow = false,
  turns,
}: {
  children: ReactNode;
  aside: ReactNode;
  /** The card folded to its rail: as narrow as the Battle page's. */
  narrow?: boolean;
  /** The turns' sheet, opened from the tab's own bar — told
   *  whether it is a sheet now (`onSheet`), and whether it is open. */
  turns?: { open: boolean; onOpen: (open: boolean) => void; onSheet: (sheet: boolean) => void };
}) {
  const t = useT();
  const [ref, w] = useBoxWidth();
  const [selfOpen, setSelfOpen] = useState(false);
  const open = turns ? turns.open : selfOpen;
  const setOpen = turns ? turns.onOpen : setSelfOpen;
  // No room for the turns beside the plan —
  // they slide over it as a sheet, opened from a press above the plan.
  const sheet =
    w > 0 &&
    w <
      CONTROLS.plans.besideMin +
        (narrow ? CONTROLS.moves.wRail : CONTROLS.moves.w) +
        CONTROLS.layout.boardGap;
  const onSheet = turns?.onSheet;
  // The sheet follows this box's own measured width, which only this side
  // reads; the parent mirrors it to put the Turns button in its bar.
  // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-data-to-parent -- a measured width, known here only
  useEffect(() => onSheet?.(sheet), [onSheet, sheet]);
  return (
    <Stack ref={ref} spacing={CONTROLS.gap.toolbar} sx={{ ...FLEX_FILL, minWidth: 0 }}>
      {sheet && !turns && (
        <Stack direction="row" sx={{ justifyContent: "flex-end" }}>
          <Button endIcon={<ChevronLeftRounded />} onClick={() => setOpen(true)}>
            {t("battle.turns")}
          </Button>
        </Stack>
      )}
      <Box
        sx={{
          ...FLEX_FILL,
          minWidth: 0,
          display: "grid",
          gridTemplateColumns: sheet
            ? "minmax(0, 1fr)"
            : `minmax(0, 1fr) ${narrow ? CONTROLS.moves.wRail : CONTROLS.moves.w}px`,
          gridTemplateRows: "minmax(0, 1fr)",
          gap: CONTROLS.gap.section,
        }}
      >
        <Box sx={{ minWidth: 0, minHeight: 0 }}>{children}</Box>
        {!sheet && <Box sx={{ minWidth: 0, minHeight: 0 }}>{aside}</Box>}
      </Box>
      <Sheet
        open={sheet && open}
        onClose={() => setOpen(false)}
        heading={t("battle.turns")}
        width={CONTROLS.moves.w + CONTROLS.layout.sheetPad}
      >
        {aside}
      </Sheet>
    </Stack>
  );
}

/** Whom this team's chips can NAME (`NamedChampChip`). */
export function castOf(fieldedTeam: FieldedTeam): NamedCast {
  return { slots: fieldedTeam.slots, bench: fieldedTeam.bench, place: fieldedTeam.place };
}

/** The team editor's "Battle plan" face — edits `team.plan`. Kits come from the
 *  corpus (`src/kits.ts`). Memoized: the tree is the costliest thing on the
 *  tab, and the app's polls re-render the page around it every few seconds
 *  with nothing in it changed — a 30-skill-priority tree redrawn that often held a
 *  play-ahead beside it to a move or two a second. */
export const PlanFace = memo(PlanFaceBody);

/** The rail's champion filter, past `KIT_FILTER_FROM` champions:
 *  the bar to draw, and which champion types it lets through. */
export type KitFilter = { bar: ReactNode; shows: (typeId: number) => boolean };

/** More champions than this, and the rail gets the champion filter. */
export const KIT_FILTER_FROM = 12;

function PlanFaceBody({
  fieldedTeam,
  onChange,
  onReorder,
  solo,
  pv,
  chosen,
  flash,
  kitFilter,
  camera,
}: {
  /** The host's camera for the two plan cards, right of "Show one champion
   *  at a time" in this card's head. */
  camera?: ReactNode;
  /** The champion filter, handed in only for a team past `KIT_FILTER_FROM`. */
  kitFilter?: KitFilter;
  fieldedTeam: FieldedTeam;
  /** Patches the team. */
  onChange: (patch: Partial<FieldedTeam>) => void;
  /** A member moved from the rail: `from` and `before` count the team's
   *  members as this face sees them (the field, then the pool; `before` =
   *  that count for the end). A FieldedTeam patch cannot say it — members are
   *  owned copies, which only the host holds — so the host re-orders. Absent
   *  = the order is not to be changed from here (a locked team). */
  onReorder?: (from: number, before: number) => void;
  /** Rail solo: show only this champion's skills on open (a team tile's
   *  skill priorities pill was clicked); null = bench hidden, field shown. */
  solo: number | null;
  /** The fight preview this face evaluates against — owned by the tab, so
   *  the battle goal under the board reads the same turn. */
  pv: ReturnType<typeof useFightPreview>;
  /** The skill priorities that chose the move played ahead under the pointer (the Moves
   *  card beside the tree) — ringed, apart from the preview's fired path. */
  chosen?: ReadonlySet<string> | null;
  /** The skill priorities that chose a move CLICKED in the Moves card, in the order the
   *  plan walked them (the one that acted last): scrolled into view and lit
   *  for a moment. A new object per click. */
  flash?: { skillPriorities: string[] } | null;
}) {
  const t = useT();
  const [boardRef, boardW] = useBoxWidth();
  const [kitsOpen, setKitsOpen] = useState(false);
  const confirm = useConfirm();
  const team: TeamPlan = useMemo(() => teamPlanOf(fieldedTeam), [fieldedTeam]);
  // Every champion a cast names too: a member of an imported team this
  // account does not own is in no slot, and her skill priorities still name her skills.
  const kits = useKits([
    ...[...fieldedTeam.slots, ...fieldedTeam.bench].map((c) => c.type_id),
    ...[...walkNodes(fieldedTeam.plan)].flatMap((n) =>
      n.kind === "cast" ? [n.champ.type_id] : [],
    ),
  ]);
  const members = useMemo(() => teamMembers(fieldedTeam, kits), [fieldedTeam, kits]);
  const skillSlots = Math.max(STANDARD_KIT_SLOTS, ...members.map((m) => m.kit.length));
  const setNodes = (nodes: PlanNode[]) => onChange({ plan: nodes });
  const cast: NamedCast = useMemo(() => castOf(fieldedTeam), [fieldedTeam]);

  // ---- named conditions: the team's, and the one open for editing ----
  const named = fieldedTeam.named;
  // The dialog's DRAFT (`NamedDialog`): `isNew` = not on the team yet,
  // `from` = the group it names, which keeps its place until Save.
  const [editing, setEditing] = useState<{
    draft: NamedCond;
    isNew: boolean;
    from?: string;
  } | null>(null);
  const editNamed = (id: string) => {
    const n = named.find((x) => x.id === id);
    if (n) setEditing({ draft: n, isNew: false });
  };
  // A line, a group or a whole condition being kept as a template.
  const templateSaver = useTemplateSaver(named);
  const namedCtx: NamedCtx = {
    list: named,
    onTemplate: templateSaver.open,
    onName: (groupId) => {
      const g = groupToName(fieldedTeam, groupId);
      // Fresh ids: the group's own still stand in the team until Save.
      if (g)
        setEditing({
          draft: {
            id: uid(),
            name: freshNamedName(named),
            cond: freshGroupIds(withOff(g, false)),
          },
          isNew: true,
          from: groupId,
        });
    },
    onEdit: editNamed,
  };
  const newNamed = () =>
    setEditing({
      draft: { id: uid(), name: freshNamedName(named), cond: groupOf() },
      isNew: true,
    });
  const saveNamed = () => {
    if (!editing) return;
    const { draft, isNew, from } = editing;
    setEditing(null);
    // ONE patch for the plan, the battle goal and the list: the group may stand in
    // any of them, and its place takes the new line. A group no longer there
    // still leaves its draft, as a new one.
    const r = from ? nameGroup(fieldedTeam, from, draft.name) : null;
    if (r)
      onChange({
        ...r.team,
        named: r.team.named.map((n) => (n.id === r.id ? { ...draft, id: r.id } : n)),
      });
    else if (isNew) onChange({ named: [...named, draft] });
    else onChange({ named: named.map((n) => (n.id === draft.id ? draft : n)) });
  };
  const deleteNamed = async (id: string) => {
    if (
      !(await confirm({
        title: t("named.deleteTitle"),
        detail: t("named.deleteDetail"),
        action: t("named.delete"),
      }))
    )
      return;
    setEditing(null);
    onChange(removeNamed(fieldedTeam, id));
  };

  // ---- hidden champions: the rail's faces, and the skill priorities that cast them ----
  // Hidden = decluttered, never disabled: the plan still plays those skill priorities;
  // the tree folds them to a thin row that says how many.
  // Everyone's skills show by default; only an
  // explicit solo (a team tile's skill priorities pill) narrows the rail on open.
  // One at a time is remembered like the Skill priorities
  // card's condition layout: one champion shown, every other hidden.
  const [one, setOne] = useSessionState("teams:kitOne", () => false);
  const keyOf = (m: Member) => memberKey(m.type_id, m.nth);
  const keys = members.map(keyOf);
  // The rail's faces: the kits' filter narrows them, and one at a time
  // moves only among those.
  const railMembers = kitFilter ? members.filter((m) => kitFilter.shows(m.type_id)) : members;
  const railKeys = railMembers.map(keyOf);
  /** A member key casting for one of `typeIds` (`memberKey`'s champion part). */
  const casts = (k: string, typeIds: number[]) =>
    typeIds.some((id) => k.split("#")[0] === champKey(id));
  // Many at a time: the hidden ones — everyone shown on open, or `solo` alone.
  const [many, setMany] = useState<ReadonlySet<string>>(() =>
    solo == null
      ? new Set()
      : new Set(members.filter((m) => !sameChamp(m.type_id, solo)).map(keyOf)),
  );
  // One at a time: the one shown. DERIVED, never mirrored into `many` — a
  // champion the team gains, or the shown one leaving the rail (the
  // filter, a team change), falls back to the rail's first face rather than
  // leaving two shown or nobody.
  const [oneKey, setOneKey] = useState<string | undefined>(() => {
    const m = solo == null ? undefined : members.find((x) => sameChamp(x.type_id, solo));
    return m && keyOf(m);
  });
  const shownOne = oneKey != null && railKeys.includes(oneKey) ? oneKey : railKeys[0];
  const hidden: ReadonlySet<string> = one ? new Set(keys.filter((k) => k !== shownOne)) : many;
  /** Turning it on keeps the first champion shown; off, everyone shows. */
  const switchOne = () => {
    if (one) setMany(new Set());
    else setOneKey(railKeys.find((k) => !many.has(k)));
    setOne(!one);
  };
  /** `all` = the app's gesture for every sibling (Ctrl/⌘-click or
   *  right-click): every other champion takes this one's new state. One at
   *  a time, a click shows that champion alone, and on the one shown moves
   *  to the next. */
  const toggleHidden = (k: string, all = false) => {
    if (one) {
      setOneKey(k !== shownOne ? k : railKeys[(railKeys.indexOf(k) + 1) % railKeys.length]);
      return;
    }
    setMany((h) => {
      if (all) return h.has(k) ? new Set() : new Set(keys);
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };
  const showChamps = (typeIds: number[]) => {
    if (one) setOneKey((o) => keys.find((k) => casts(k, typeIds)) ?? o);
    else setMany((h) => new Set([...h].filter((k) => !casts(k, typeIds))));
  };
  const oneTile = (
    <FlagTile
      label={t(one ? "plan.palette.oneOff" : "plan.palette.oneOn")}
      detail={t("plan.palette.oneDetail")}
      on={one}
      onClick={switchOne}
    >
      <PersonRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
    </FlagTile>
  );

  // ---- preview: source, the loaded input (shared hook) ----
  // Opens on the LIVE battle: someone opening the plan
  // is usually looking at a fight that is running right now. With no battle
  // running the hook falls back with "no live battle" rather than erroring.
  // The input's unit is whoever ACTS in the shown turn.
  // The source is the tab's Preview tile; the face only needs what it
  // evaluates the plan against. The preview is the TAB's (one row for the
  // plan and the battle goal), handed in.
  const { preview, input, note: previewNote, noBattle } = pv;

  const trace: EvalTrace | null = useMemo(
    () => (input ? evaluatePlan(team, input) : null),
    [team, input],
  );
  // How an IF's condition reads: down its rails (one term a row), or across
  // (terms side by side, wrapping) — the Skill priorities card's toggle.
  // A long condition costs height one way and width the other.
  const [across, setAcross] = useSessionState("teams:condAcross", () => false);
  const rowButtons = useRowButtons();
  const skillPriorityNo = useMemo(() => skillPriorityNumbers(fieldedTeam.plan), [fieldedTeam.plan]);

  // ---- a clicked move shows its skill priorities ----
  // Imperative (`lightUp`): a second click on the same move plays it again.
  const skillPrioritiesRef = useRef<HTMLDivElement | null>(null);
  const flashColor = LIGHT_COLOR;
  useEffect(() => {
    const host = skillPrioritiesRef.current;
    if (!flash || !host) return;
    // A skill priority folded away (its champion hidden) lights its fold row.
    const rows = [
      ...new Set(
        flash.skillPriorities.flatMap((id) => {
          const q = CSS.escape(id);
          const el = host.querySelector<HTMLElement>(
            `[data-skill-priority="${q}"], [data-hides~="${q}"]`,
          );
          return el ? [el] : [];
        }),
      ),
    ];
    // The skill priority that ACTED is the last the plan walked into.
    rows[rows.length - 1]?.scrollIntoView({
      block: "nearest",
      behavior: prefersStill() ? "auto" : "smooth",
    });
    const lit = lightUp(rows, flashColor);
    return () => lit.forEach((a) => a.cancel());
  }, [flash, flashColor]);

  // ---- what an edit added opens where it lands, and lights the same way ----
  const ids = useMemo(
    () => planIds(fieldedTeam.plan, fieldedTeam.named),
    [fieldedTeam.plan, fieldedTeam.named],
  );
  useArrivals(fieldedTeam.id, ids);

  // ---- drag wiring ----
  const [dragging, setDragging] = useState<DragData | null>(null);
  const ctrlHeld = useCtrlHeld();
  const sensors = useBoardDnd();
  const theme = useTheme();
  // Every condition of this board — an IF's, a skill priority's own lines, a named
  // condition's, the open dialog's draft. A named one open for editing is
  // its DRAFT only: the team's copy carries the same ids, and a drop
  // reaching it would skip Save.
  const drafted = editing && !editing.isNew ? editing.draft.id : null;
  const boardRoots = () => [
    ...planConds(fieldedTeam.plan),
    ...named.filter((n) => n.id !== drafted).map((n) => n.cond),
    ...(editing ? [editing.draft.cond] : []),
  ];
  /** The line of a dragged condition that the place under it has no words
   *  for — "the unit weighed" outside a target's IF.
   *  Such a drop is refused, and the ghost says why. */
  const misfitOf = (drag: DragData | null, drop: DropData | null): Cond | null => {
    if (drag?.kind !== "term" || !drop) return null;
    const onChip = drop.zone === "chip" && drop.accept === "target";
    if (drop.zone !== "termGap" && drop.zone !== "step" && !onChip) return null;
    const root = boardRoots().find((g) => g.id === drag.rootId);
    // Dropped where nothing counts, a line says "at least n" itself.
    const term = root ? termAlone(root, drag.id) : null;
    if (!term) return null;
    // A skill priority takes a condition as its own IF line, which weighs nobody; a
    // target chip takes it as its target's IF, which weighs each unit.
    const weighs =
      onChip ||
      (drop.zone === "termGap" &&
        [...walkNodes(fieldedTeam.plan)].some(
          (n) => "target" in n && targetCond(n.target)?.id === drop.rootId,
        ));
    return strandedIn(t, term, "plan", skillSlots, weighs);
  };
  /** Over a cast's target chip, what the drop would make the target —
   *  null when it cannot aim there; undefined = not over one. */
  const aimedOf = (drag: DragData, drop: DropData | null): TargetPolicy | null | undefined => {
    if (!aimsAt(drag) || drop?.zone !== "chip" || drop.accept !== "target") return undefined;
    const node = findNode(fieldedTeam.plan, drop.id);
    if (!node || !("target" in node)) return null;
    const root = drag.kind === "term" ? boardRoots().find((g) => g.id === drag.rootId) : undefined;
    const term = root && drag.kind === "term" ? termAlone(root, drag.id) : null;
    return aimedTarget(drag, term, node.target, drop.side);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const drag = e.active.data.current as DragData | undefined;
    const drop = e.over?.data.current as DropData | undefined;
    if (!drag || !drop) return;
    if (drop.zone === "face") {
      if (drag.kind === "face" && drag.member != null) onReorder?.(drag.member, drop.index);
      return;
    }
    if (misfitOf(drag, drop)) return;
    // ONE patch writing every condition through `f`: a drop may take from
    // one and land in another.
    const roots = boardRoots();
    const patchConds = (f: (g: CondGroup) => CondGroup, plan = fieldedTeam.plan) => {
      if (editing)
        setEditing({ ...editing, draft: { ...editing.draft, cond: f(editing.draft.cond) } });
      onChange({
        plan: mapPlanConds(plan, f),
        named: named.map((n) => (n.id === drafted ? n : { ...n, cond: f(n.cond) })),
      });
    };
    if (drop.zone === "bin") {
      if (drag.kind === "line") {
        setNodes(withoutLine(fieldedTeam.plan, drag.skillPriorityId, drag.id));
        return;
      }
      // A named condition: deleted as its own Delete does, asking first.
      if (drag.kind === "named") {
        void deleteNamed(drag.id);
        return;
      }
      if (drag.kind === "term") {
        const root = boardRoots().find((g) => g.id === drag.rootId);
        const rest = root ? removeTerm(root, drag.id) : null;
        if (root && rest) patchConds((g) => (g.id === root.id ? rest : g));
        return;
      }
      if (drag.kind !== "node") return;
      const src = findNode(fieldedTeam.plan, drag.id);
      if (!src) return;
      const n = nestedIfs(src);
      void (async () => {
        if (
          n > 0 &&
          !(await confirm({
            title: t("plan.row.deleteBranch"),
            detail: t("plan.row.deleteBranchDetail", { n }),
            action: t("common.delete"),
          }))
        )
          return;
        setNodes(removeNode(fieldedTeam.plan, drag.id));
      })();
      return;
    }
    if (drop.zone === "termGap") {
      if (drag.kind === "named") {
        // A named condition lands as one line — never inside its own lines.
        if (named.find((n) => n.id === drag.id)?.cond.id === drop.rootId) return;
        const ref: CondRef = { t: "ref", id: uid(), ref: drag.id };
        patchConds((g) =>
          g.id === drop.rootId ? (insertTerm(g, drop.groupId, drop.index, ref) ?? g) : g,
        );
        return;
      }
      if (drag.kind !== "term") return;
      if (ctrlHeld) {
        // Ctrl held at drop = the drag COPIES, as a skill priority's does: the line
        // stays, a twin with fresh ids lands in the gap.
        const to = roots.find((g) => g.id === drop.rootId);
        const read = to && countWithin(to, drop.groupId) ? findTerm : termAlone;
        const src = roots.map((g) => read(g, drag.id)).find((x) => x != null);
        if (!src) return;
        const copy = freshTermIds(structuredClone(src));
        patchConds((g) =>
          g.id === drop.rootId ? (insertTerm(g, drop.groupId, drop.index, copy) ?? g) : g,
        );
        return;
      }
      // A term may cross from one condition into another (`dropTerm`
      // answers the conditions the move changed).
      const moved = dropTerm(roots, drag, drop);
      if (moved) patchConds((g) => moved.get(g.id) ?? g);
      return;
    }
    if (drop.zone === "step") {
      const target = findNode(fieldedTeam.plan, drop.id);
      if (!target || !skillPriorityTakes(drag, target, fieldedTeam.plan)) return;
      const lineOnSkillPriority = (line: SkillPriorityLine) =>
        mapNodes(fieldedTeam.plan, (n) =>
          n.id === drop.id && isLineSkillPriority(n) ? withLine(n, line) : n,
        );
      if (drag.kind === "line") {
        // A whole line onto another skill priority: it moves, or with Ctrl a copy goes.
        const src = findNode(fieldedTeam.plan, drag.skillPriorityId);
        const line =
          src && isLineSkillPriority(src) ? src.lines?.find((x) => x.id === drag.id) : null;
        if (!line) return;
        const landed = lineOnSkillPriority(ctrlHeld ? freshLineIds(structuredClone(line)) : line);
        setNodes(ctrlHeld ? landed : withoutLine(landed, drag.skillPriorityId, drag.id));
        return;
      }
      if (drag.kind === "new" || drag.kind === "inLine") {
        // The rail's IF or IN tile: a fresh line on the skill priority.
        setNodes(lineOnSkillPriority(drag.kind === "inLine" ? newInLine() : newWhenLine()));
        return;
      }
      if (drag.kind === "node") {
        // The IF block around this skill priority alone: its condition moves onto it.
        setNodes(
          mapNodes(fieldedTeam.plan, (n) => (n.id === drag.id ? (ifOntoSkillPriority(n) ?? n) : n)),
        );
        return;
      }
      if (!carriesCond(drag)) return;
      // The condition becomes the skill priority's IF: a named one as its one line;
      // a term leaves where it stood (the group it left settles), a whole
      // group becomes the IF itself.
      let term: CondTerm | null;
      let left: (g: CondGroup) => CondGroup = (g) => g;
      if (drag.kind === "named") term = { t: "ref", id: uid(), ref: drag.id };
      else {
        const root = roots.find((g) => g.id === drag.rootId);
        const found = root ? termAlone(root, drag.id) : null;
        if (!root || !found) return;
        // Ctrl held: a copy goes onto the skill priority, the line stays.
        term = ctrlHeld ? freshTermIds(structuredClone(found)) : found;
        if (!ctrlHeld) {
          const rest = removeTerm(root, drag.id);
          if (!rest) return;
          left = (g) => (g.id === root.id ? rest : g);
        }
      }
      const cond = term.t === "group" ? withOff(term, false) : groupOf([term]);
      patchConds(left, lineOnSkillPriority(newWhenLine(cond)));
      return;
    }
    if (drop.zone === "gap") {
      if (drag.kind === "node") {
        if (ctrlHeld) {
          // Ctrl held at drop = the drag COPIES: the source stays, a fresh
          // twin lands in the gap.
          const src = findNode(fieldedTeam.plan, drag.id);
          if (src)
            setNodes(
              insertNode(
                fieldedTeam.plan,
                reassignIds([structuredClone(src)])[0],
                drop.path,
                drop.index,
              ),
            );
          return;
        }
        const from = listAtPath(fieldedTeam.plan, drop.path).findIndex((n) => n.id === drag.id);
        const at = gapToIndex(from, drop.index);
        // Where it stands already: nothing to write.
        if (from >= 0 && at === from) return;
        const next = moveNode(fieldedTeam.plan, drag.id, drop.path, at);
        if (next !== fieldedTeam.plan) setNodes(next);
      } else if (drag.kind === "new")
        setNodes(insertNode(fieldedTeam.plan, drag.create(), drop.path, drop.index));
      return;
    }
    if (drop.zone === "chip" && drop.accept === "target" && aimsAt(drag)) {
      const node = findNode(fieldedTeam.plan, drop.id);
      if (!node || !("target" in node)) return;
      const root = drag.kind === "term" ? roots.find((g) => g.id === drag.rootId) : undefined;
      // A line of this target's own IF dropped on its chip: already there.
      if (root && root.id === targetCond(node.target)?.id) return;
      const found = root && drag.kind === "term" ? termAlone(root, drag.id) : null;
      const term = found && ctrlHeld ? freshTermIds(structuredClone(found)) : found;
      const aimed = aimedTarget(drag, term, node.target, drop.side);
      if (!aimed) return;
      // A rail tile's IF gets fresh ids per drop: two casts given the same
      // tile never share one.
      const next =
        drag.kind === "target" && aimed.t === "where" && aimed.cond
          ? { ...aimed, cond: freshGroupIds(aimed.cond) }
          : aimed;
      const plan = mapNodes(fieldedTeam.plan, (n) =>
        n.id === drop.id && "target" in n ? { ...n, target: next } : n,
      );
      // A condition moves onto the target unless Ctrl copies it; the rail
      // it left settles.
      const rest = root && drag.kind === "term" && !ctrlHeld ? removeTerm(root, drag.id) : null;
      if (root && rest) patchConds((g) => (g.id === root.id ? rest : g), plan);
      else setNodes(plan);
      return;
    }
    if (drag.kind !== "face" || !drag.unit) return;
    const unit = drag.unit;
    // A unit dropped on a chip binds it: subject → "that champion on that
    // side", target → the fixed champion. `nth` is counted in the pool the
    // binding resolves against, or a copy that is not the first is a number
    // the evaluator never reaches.
    const champIn = (pool: BattleUnit[] | null) => ({
      type_id: unit.type_id,
      name: fullName(unit),
      nth: copyIndex(pool, unit),
    });
    // A subject or value chip may stand in a named condition's rail too.
    if (drop.accept !== "target") {
      const side = input && (drag.side === "ally" ? input.allies : input.enemies);
      patchConds((g) => bindUnitDrop(g, drop, drag.side, champIn(side)));
      return;
    }
    // `champ` only ever resolves against living enemies, so an ALLY dropped
    // there would silently never fire: a fallen one means "raise this one",
    // a living one "cast on this one".
    const targetKind = drag.side === "ally" ? (isDead(unit) ? "deadChamp" : "allyChamp") : "champ";
    const champ = champIn(input && namedTargetPool(targetKind, input));
    setNodes(
      mapNodes(fieldedTeam.plan, (n) =>
        (n.kind === "cast" || n.kind === "a1") && n.id === drop.id
          ? {
              ...n,
              target: { t: targetKind, order: [champ] },
            }
          : n,
      ),
    );
  };

  // ---- what the plan would play on the shown turn ----
  // Said by LIGHTING it in the rail (the framed
  // sentence above the tree went): the skill's tile on the acting champion's
  // row, AUTO or GIVE UP among the other skill priorities. The sentence is that tile's
  // hover. What has no tile — "nothing fires", a skill the kit library does
  // not list — is a line in the Skill priorities card's head, where the loading notes
  // stand too.
  const would: Would | null = (() => {
    if (!trace || !input) return null;
    const d = trace.decision;
    // Names in the name look: the sentence is a tile's hover and a head line
    // (`TruncatedText`), both draw the marks.
    const who = markName(fullName(input.unit));
    if (d.action === "cast") {
      const node = findNode(fieldedTeam.plan, d.nodeId);
      const kit = kits(input.unit.type_id);
      const what =
        node?.kind === "a1" ? t("plan.verdict.theirA1Mid") : markName(skillLabel(t, kit, d.skill));
      // Two WHOLE sentences rather than one with a tail spliced on: whether a
      // target is named changes the clause, and where that clause sits is the
      // language's own call.
      // The tile is lit by the kit's own id: the skill cast may be its slot
      // twin on another variant (`planSkillIndex`).
      const at = planSkillIndex(kit, d.skill);
      return {
        lit:
          at >= 0
            ? {
                kind: "cast",
                champTypeId: input.unit.type_id,
                nth: copyIndex(input.allies, input.unit),
                skillTypeId: kit[at].type_id,
              }
            : null,
        text: d.target
          ? t("plan.verdict.castOn", { who, what, target: markName(fullName(d.target)) })
          : t("plan.verdict.castGameTargeting", { who, what }),
      };
    }
    if (d.action === "giveup")
      return { lit: { kind: "giveup" }, text: t("plan.verdict.wouldGiveUp", { who }) };
    if (d.action === "best")
      return { lit: { kind: "best" }, text: t("plan.verdict.bestPlays", { who }) };
    return d.nodeId
      ? { lit: { kind: "auto" }, text: t("plan.verdict.autoPlays", { who }) }
      : { lit: null, text: t("plan.verdict.nothingFires", { who }) };
  })();
  // The Skill priorities card's head line: why there is no board yet, or that nothing
  // fires. It sits in the title row's own reserved height, so nothing under
  // it moves when it comes, goes or changes.
  // BEST decides on the running battle alone: the game makes the battle
  // when it starts, so before that there is nothing for BEST to try.
  const bestWaits =
    noBattle && [...walkNodes(fieldedTeam.plan)].some((n) => n.kind === "best" && !n.off);
  const headNote =
    preview !== "off" && !input ? (
      <TruncatedText
        variant="warn"
        text={bestWaits ? t("preview.noBattleBest") : (previewNote ?? t("preview.loading"))}
      />
    ) : would && !would.lit ? (
      // One line, whatever the names: the whole sentence is its hover.
      <TruncatedText variant="hint" text={would.text} />
    ) : null;

  const condCtx: CondCtx = {
    lane: "plan",
    input,
    skillSlots,
    copiesOf: (t) => fieldedCopies(fieldedTeam, t),
    cast,
    effectKinds: seenEffects(input),
    trace,
    unitDrag: carriesUnit(dragging),
    termDrag: termDragOf(dragging),
    across,
    named: namedCtx,
  };

  // Too narrow for the rail beside the
  // skill priorities (a phone), the kits fold into a strip above them.
  const stacked = boardW > 0 && boardW < CONTROLS.layout.planStackW;
  const kitRail = (
    <KitRail
      wide={stacked}
      members={railMembers}
      filterBar={kitFilter?.bar}
      oneTile={oneTile}
      nowhere={fieldedTeam.place == null}
      live={fieldedTeam.place?.t === "liveArena"}
      count={fieldedTeam.slots.length + fieldedTeam.bench.length}
      hidden={hidden}
      onToggle={toggleHidden}
      input={input}
      previewing={preview !== "off" || input != null}
      lit={would?.lit ?? null}
      litTip={would?.text ?? null}
      dragging={dragging}
      onAdd={(create) => setNodes([...fieldedTeam.plan, create()])}
      // A filtered rail hides members: a move between them has no true place.
      onReorder={kitFilter ? undefined : onReorder}
      named={named}
      usesOf={(id) => namedUses(fieldedTeam, id)}
      onEditNamed={editNamed}
      onNewNamed={newNamed}
    />
  );
  const board = (
    <Box
      ref={boardRef}
      sx={{
        display: "grid",
        gridTemplateColumns: stacked
          ? "minmax(0, 1fr)"
          : `${CONTROLS.plans.rail.w}px minmax(0, 1fr)`,
        ...(stacked && { gridTemplateRows: "auto minmax(0, 1fr)" }),
        // As tall as the tab has room, and each column scrolls ITSELF: the
        // rail under a big team, the skill priorities under a long plan.
        ...(!stacked && { gridTemplateRows: "minmax(0, 1fr)" }),
        ...FILL_HEIGHT,
        gap: CONTROLS.gap.section,
        alignItems: "start",
      }}
    >
      {/* Too narrow for the rail beside the skill priorities, the
          kits fold into a strip above them. */}
      {stacked && (
        <Stack
          sx={{
            minWidth: 0,
            maxHeight: CONTROLS.layout.kitsMaxH,
            overflowY: "auto",
            ...SCROLL_END,
            ...PHONE_GROWS,
          }}
        >
          <FoldBar label={t("plan.kits")} open={kitsOpen} onToggle={() => setKitsOpen((v) => !v)} />
          {kitsOpen && kitRail}
        </Stack>
      )}
      {!stacked && kitRail}
      <Stack
        spacing={CONTROLS.gap.toolbar}
        data-testid="plan-skill-priorities"
        {...rowButtons.attrs}
        sx={{ ...FILL_HEIGHT, alignSelf: "stretch", minWidth: 0 }}
      >
        {/* The card takes the room there is and the steps scroll inside it —
            the head, with the toggle, stays put. */}
        <Box sx={FLEX_FILL} data-shot="plan-skillPriorities">
          <Card
            title={t("plan.skillPriorities.title")}
            plain
            fill
            badge={
              <Stack
                direction="row"
                sx={{
                  flex: 1,
                  minWidth: 0,
                  alignItems: "center",
                  gap: CONTROLS.gap.toolbar,
                  ml: CONTROLS.gap.toolbar,
                  // Stacked (a phone), the verbs take the line
                  // under the title, and wrap rather than run out of the card.
                  ...(stacked && { flexBasis: "100%", flexWrap: "wrap", ml: 0 }),
                }}
              >
                {headNote && (
                  <Box data-testid="plan-head-note" sx={{ minWidth: 0 }}>
                    {headNote}
                  </Box>
                )}
                <Box sx={{ flex: 1 }} />
                {oneTile}
                {camera}
                <FlagTile
                  label={t(
                    across ? "plan.skillPriorities.condDown" : "plan.skillPriorities.condAcross",
                  )}
                  on={across}
                  onClick={() => setAcross((v) => !v)}
                >
                  <ViewWeekRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                </FlagTile>
                {rowButtons.button}
                {rowButtons.menu}
                <ClearAllButton
                  label={t("plan.clear.label")}
                  empty={fieldedTeam.plan.length === 0 ? t("plan.clear.empty") : undefined}
                  confirmTitle={t("plan.clear.confirmTitle")}
                  confirmDetail={t("plan.clear.confirmDetail", { named: t("named.title") })}
                  onClear={() => setNodes([])}
                />
                <PlanManualButton fieldedTeam={fieldedTeam} />
              </Stack>
            }
          >
            <Box
              ref={skillPrioritiesRef}
              data-testid="plan-skill-priorities-scroll"
              // A lit skill priority's ring is an OUTLINE (it takes no room), and a
              // scroll box clips what stands outside it — the right edge of
              // every skill priority, the top of the first, the bottom of the last.
              // A ring's width of room on every side keeps it whole.
              sx={{
                ...FLEX_FILL,
                overflowY: "auto",
                ...SCROLL_END,
                ...PHONE_GROWS,
                scrollbarGutter: "stable",
                p: `${CONTROLS.plans.insert}px`,
              }}
            >
              <Tree
                path={[]}
                fieldedTeam={fieldedTeam}
                trace={trace}
                chosen={chosen ?? null}
                input={input}
                cond={condCtx}
                kits={kits}
                hidden={hidden}
                onShow={showChamps}
                entered
                skillPriorityNo={skillPriorityNo}
                dragging={dragging}
                onChange={setNodes}
                patch={onChange}
                confirm={confirm}
              />
            </Box>
          </Card>
        </Box>
      </Stack>
    </Box>
  );

  return (
    // Every face under the plan opens her card as this team's plan shows her.
    <PlanFaceTeamContext value={fieldedTeam}>
      <DndContext
        // A LOCKED team (the host withholds `onReorder`) is not re-arranged:
        // with no sensor nothing on the board can be picked up — a skill priority, a
        // condition, a face — where the drop was refused only after the drag.
        sensors={lockedSensors(sensors, !onReorder)}
        collisionDetection={boardCollision}
        onDragStart={(e: DragStartEvent) =>
          setDragging((e.active.data.current as DragData) ?? null)
        }
        autoScroll={BOARD_AUTOSCROLL}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        {board}
        <DropBin label={t("common.dropDelete")} takes={takesToBin} />
        {templateSaver.dialog}
        {editing && (
          <NamedDialog
            draft={editing.draft}
            uses={editing.from ? 1 : editing.isNew ? 0 : namedUses(fieldedTeam, editing.draft.id)}
            ctx={condCtx}
            onDraft={(draft) => setEditing({ ...editing, draft })}
            onSave={saveNamed}
            onCancel={() => setEditing(null)}
            onDelete={editing.isNew ? undefined : () => void deleteNamed(editing.draft.id)}
          />
        )}
        <DragOverlay dropAnimation={null} zIndex={theme.zIndex.modal}>
          {dragging && (
            <Box sx={{ transform: `rotate(${CONTROLS.plans.ghost.tilt}deg)` }}>
              <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
                {dragging.kind !== "node" ? (
                  <StatusBadge label={dragging.label} color="primary" />
                ) : (
                  <StatusBadge
                    label={
                      nodeKindInfo(findNode(fieldedTeam.plan, dragging.id)?.kind ?? "cast").keyword
                    }
                    color="primary"
                  />
                )}
                {(dragging.kind === "node" ||
                  dragging.kind === "term" ||
                  dragging.kind === "line") &&
                  ctrlHeld && <StatusBadge label={t("plan.drag.copy")} color="warning" />}
                <BinBadge label={t("plan.drag.delete")} />
                <DropVerdict dragging={dragging} misfitOf={misfitOf} aimedOf={aimedOf} />
              </Stack>
            </Box>
          )}
        </DragOverlay>
      </DndContext>
    </PlanFaceTeamContext>
  );
}

/** Which copy of a champion a dragged unit is in `pool` — set only when the
 *  pool holds more than one, so a plain drop stays a plain name.
 *
 *  `pool` must be the SAME array the evaluator resolves `nth` against
 *  (`EvalInput.allies` / `.enemies`, or `namedTargetPool` for a target),
 *  never the raw snapshot: `enemies` is living-only, so numbering over the
 *  snapshot made the 2nd living copy of a champion whose 1st copy had died
 *  read as `nth: 2`, which then resolved to `copies[1]` of a one-element
 *  list — the condition silently never fired. */
function copyIndex(pool: BattleUnit[] | null, unit: BattleUnit): number | undefined {
  if (!pool) return undefined;
  const copies = champCopies(pool, unit.type_id);
  if (copies.length < 2) return undefined;
  const i = copies.findIndex((u) => u.id === unit.id);
  return i < 0 ? undefined : i + 1;
}

/** What the plan's drop-to-delete bar takes: a skill priority, a condition, a skill priority's
 *  whole line or a named condition — never a rail tile or a face. */
const takesToBin = (_id: string, d: Record<string, unknown> | undefined) =>
  d?.kind === "node" || d?.kind === "term" || d?.kind === "line" || d?.kind === "named";

/** What the ghost says the drop under it will do: refuse a line the place
 *  cannot read, or name the target a cast's chip would take. It reads the
 *  zone under the pointer ITSELF (`useDndContext`), so a drag crossing the
 *  plan re-renders this badge, never the board. */
function DropVerdict({
  dragging,
  misfitOf,
  aimedOf,
}: {
  dragging: DragData;
  misfitOf: (drag: DragData, drop: DropData | null) => Cond | null;
  aimedOf: (drag: DragData, drop: DropData | null) => TargetPolicy | null | undefined;
}) {
  const t = useT();
  const { over } = useDndContext();
  const drop = (over?.data.current as DropData | undefined) ?? null;
  const misfit = misfitOf(dragging, drop);
  if (misfit)
    return (
      <StatusBadge label={t("cond.fit.notHere", { line: condLabel(t, misfit) })} color="error" />
    );
  const aimed = aimedOf(dragging, drop);
  if (aimed === null) return <StatusBadge label={t("plan.target.illegal")} color="error" />;
  if (aimed)
    return (
      <StatusBadge
        label={t(
          dragging.kind === "term" ? "plan.drag.becomesTargetIf" : "plan.drag.becomesTarget",
        )}
        color="success"
      />
    );
  return null;
}

/** How many IFs an IF holds — a delete that takes more than one branch
 *  asks first, from its menu and from the rail alike. */
function nestedIfs(node: PlanNode): number {
  return node.kind === "if"
    ? [...walkNodes([...node.then, ...node.else])].filter((n) => n.kind === "if").length
    : 0;
}

/** The plan with skill priority `stepId`'s line `lineId` taken off; a skill priority left with no
 *  line carries no `lines` key (never stored empty). */
function withoutLine(nodes: PlanNode[], stepId: string, lineId: string): PlanNode[] {
  return mapNodes(nodes, (n) => {
    if (n.id !== stepId || !isLineSkillPriority(n)) return n;
    const lines = (n.lines ?? []).filter((x) => x.id !== lineId);
    const copy: typeof n = { ...n, lines };
    if (!lines.length) delete copy.lines;
    return copy;
  });
}

function mapNodes(nodes: PlanNode[], f: (n: PlanNode) => PlanNode): PlanNode[] {
  return nodes.map((n) => {
    const m = f(n);
    return m.kind === "if" ? { ...m, then: mapNodes(m.then, f), else: mapNodes(m.else, f) } : m;
  });
}

// --------------------------------- kit rail ----------------------------------

/** Whose turn it is on the previewed board, as the rail's faces wear it. */
type TurnCue = "acting" | "next" | null;

/** What the plan would play on the shown turn, as the rail lights it: a
 *  skill's tile on the acting champion's row, or AUTO / GIVE UP among the other
 *  skill priorities. */
type Lit =
  | { kind: "cast"; champTypeId: number; nth?: number; skillTypeId: number }
  | { kind: "auto" }
  | { kind: "best" }
  | { kind: "giveup" };

/** …and the sentence that says it: the lit tile's hover, or — with nothing
 *  to light (`lit` null: nothing fires) — a line in the Skill priorities card's head. */
type Would = { lit: Lit | null; text: string };

/** The rail as the plan's manual shows it: this team's first champions, and
 *  one named condition. The manual draws it inert, so nothing here acts. */
export function KitRailExample(props: {
  fieldedTeam: FieldedTeam;
  kits: (typeId: number) => PlanSkill[];
  named: readonly NamedCond[];
}) {
  const none = () => {};
  return (
    <KitRail
      members={teamMembers(props.fieldedTeam, props.kits).slice(0, 2)}
      oneTile={null}
      nowhere={false}
      live={false}
      count={0}
      hidden={new Set()}
      onToggle={none}
      input={null}
      previewing={false}
      lit={null}
      litTip={null}
      dragging={null}
      onAdd={none}
      named={props.named}
      usesOf={() => 0}
      onEditNamed={none}
      onNewNamed={none}
    />
  );
}

function KitRail({
  members,
  filterBar,
  oneTile,
  nowhere,
  live,
  count,
  hidden,
  onToggle,
  input,
  previewing,
  lit,
  litTip,
  dragging,
  onAdd,
  onReorder,
  named,
  usesOf,
  onEditNamed,
  onNewNamed,
  wide = false,
}: {
  /** The rail laid across the board's whole
   *  width, folded open above the skill priorities (a phone). */
  wide?: boolean;
  /** The team's named conditions, how many lines use each, and their
   *  editor. */
  named: readonly NamedCond[];
  usesOf: (id: string) => number;
  onEditNamed: (id: string) => void;
  onNewNamed: () => void;
  members: Member[];
  /** The champion filter's bar, above the kits; absent below the threshold. */
  filterBar?: ReactNode;
  /** The one-at-a-time switch, beside the heading. */
  oneTile: ReactNode;
  /** The team plays nowhere: no field, every champion is the pool. */
  nowhere: boolean;
  /** A Live Arena team: no five are set before the picks,
   *  so every champion stands under one heading, its members. */
  live: boolean;
  /** Everybody on the team, copies included — the gap past the last one. */
  count: number;
  /** Members whose skill priorities are hidden (`memberKey`): their kit dims. */
  hidden: ReadonlySet<string>;
  /** A face pressed; `all` = every face takes its new state. */
  onToggle: (key: string, all: boolean) => void;
  /** The board the preview is on; null = plain faces, no rings. */
  input: EvalInput | null;
  /** The preview is on a source (or on a board played ahead): the enemies'
   *  block shows. Off, there is no other side to show, so it is gone. */
  previewing: boolean;
  /** The tile the plan would play on the shown turn, and the sentence its
   *  hover says; null = none is lit. */
  lit: Lit | null;
  litTip: string | null;
  dragging: DragData | null;
  onAdd: (create: () => PlanNode) => void;
  /** Absent = the team's order is not this face's to change (a locked team). */
  onReorder?: (from: number, before: number) => void;
}) {
  const t = useT();
  // A locked team (`EditLock`): its tiles add nothing, its faces still show.
  const lock = useEditLock();
  // The corpus text behind every skill — the hover says what a skill DOES,
  // not just what it is called.
  const textOf = useSkillTexts(members.flatMap((m) => m.kit.map((s) => s.type_id)));

  // ---- the previewed board, as the faces wear it ----
  const snapshot = input?.snapshot ?? null;
  const actingId = snapshot?.active_hero_id ?? null;
  // The ONE turn projection (`turnOrder`, the Battle screen's rail): the unit
  // mid-turn still sits above the threshold, so "next" is the first entry
  // that is not the one acting.
  const nextId = snapshot
    ? (turnOrder(snapshot.teams, 2).find((e) => e.unit.id !== actingId)?.unit.id ?? null)
    : null;
  const cueOf = (u: BattleUnit | null): TurnCue =>
    !u || isDead(u) ? null : u.id === actingId ? "acting" : u.id === nextId ? "next" : null;
  const ours = snapshot?.teams.find((s) => s.is_player)?.units ?? [];
  // Spent summons and fallen Hydra heads leave, as on the Battle screen: a
  // regrown head is a new unit, and the list grew with every one.
  const standing = useStandingFilter(snapshot);
  const theirs = (snapshot?.teams.find((s) => !s.is_player)?.units ?? []).filter((u) =>
    standing(u, false),
  );
  /** A member's unit on the board: its own copy when twins are split, else
   *  the copy that matters now — acting, else next, else the first alive. */
  const unitOf = (m: Member): BattleUnit | null => {
    const copies = ours.filter((u) => sameChamp(u.type_id, m.type_id));
    if (m.nth) return copies[m.nth - 1] ?? null;
    return (
      copies.find((u) => u.id === actingId) ??
      copies.find((u) => u.id === nextId) ??
      copies.find((u) => !isDead(u)) ??
      copies[0] ??
      null
    );
  };

  const fieldedCount = members.filter((m) => m.where === "field").length;
  const onAccount = members.filter((m) => m.where !== "absent").length;
  /** Where member `i` stands among the team's members; past the last one on
   *  this account, the end — an absent member has no place to move to. */
  const placeOf = (i: number) => (i < onAccount ? members[i].first : count);
  const from = dragging?.kind === "face" ? dragging.member : null;

  /** The lit cast is this member's: the champion, and the copy when split. */
  const litFor = (m: Member) =>
    lit?.kind === "cast" && sameChamp(lit.champTypeId, m.type_id) && (!m.nth || lit.nth === m.nth);
  // The face's hover is the Members card's own: her
  // card with this team's saved gear beside what she wears; the rail's own
  // hints stand on a plate above it. A member not on this account: her kind.
  const sourceOf = usePlanFaceSource();
  const memberSource = (m: Member): FaceSource =>
    m.where === "absent" ? { k: "kind", typeId: m.type_id } : sourceOf(m, "ally");
  const tiles = (m: Member, form: 1 | 2) => {
    const away = m.where === "absent";
    return (
      <Stack
        key={form}
        direction="row"
        role="group"
        aria-label={
          m.kit.some((s) => s.form === 2)
            ? t(form === 2 ? "plan.palette.secondForm" : "plan.palette.firstForm")
            : undefined
        }
        sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap }}
      >
        {m.kit.map((s, i) =>
          (s.form ?? 1) !== form ? null : (
            <RailTile
              key={`${s.type_id}-${i}`}
              dragId={`skill:${memberKey(m.type_id, m.nth)}:${s.type_id}`}
              label={s.name ?? skillSlot(m.kit, i)}
              lit={
                litFor(m) && lit?.kind === "cast" && lit.skillTypeId === s.type_id ? litTip : null
              }
              create={() =>
                newCastForSide(
                  { type_id: m.type_id, name: m.name, ...(m.nth ? { nth: m.nth } : {}) },
                  s.type_id,
                  s.side,
                  s.excludesSelf,
                )
              }
              tip={skillTip(
                t,
                m.name,
                m.kit,
                i,
                textOf(s.type_id)?.description,
                t(away ? "plan.palette.absentHint" : "plan.palette.hint"),
              )}
              onAdd={away || lock != null ? null : onAdd}
            >
              <SkillTile skills={m.kit} index={i} size={CONTROLS.plans.skillTile.row} />
            </RailTile>
          ),
        )}
      </Stack>
    );
  };

  const group = (m: Member, k: number) => {
    const key = memberKey(m.type_id, m.nth);
    const isHidden = hidden.has(key);
    const unit = unitOf(m);
    const twoForms = m.kit.some((s) => s.form === 2);
    const lastOfItsHalf = k === fieldedCount - 1 || k === onAccount - 1;
    const movable = onReorder && m.where !== "absent" ? onReorder : undefined;
    const who = markName(champPickLabel(t, m.name, m.nth));
    const foldLabel = isHidden
      ? t("plan.palette.showSkillPriorities", { name: who })
      : t("plan.palette.hideSkillPriorities", { name: who });
    return (
      <Box
        key={key}
        data-testid="rail-member"
        sx={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: `${CONTROLS.plans.rail.box}px minmax(0, 1fr)`,
          gap: CONTROLS.gap.wrap,
          alignItems: "start",
        }}
      >
        {movable && <FaceGap index={m.first} edge="before" from={from} />}
        {movable && lastOfItsHalf && <FaceGap index={placeOf(k + 1)} edge="after" from={from} />}
        <RailFace
          side="ally"
          typeId={m.type_id}
          name={m.name}
          nth={m.nth}
          source={memberSource(m)}
          unit={unit}
          cue={cueOf(unit)}
          member={movable ? m.first : null}
          quiet={dragging != null}
          label={foldLabel}
          expanded={!isHidden}
          onToggle={(all) => onToggle(key, all)}
          onNudge={
            movable
              ? (dir) => {
                  if (dir < 0 && k > 0) movable(m.first, members[k - 1].first);
                  if (dir > 0 && k < onAccount - 1) movable(m.first, placeOf(k + 2));
                }
              : undefined
          }
        />
        {/* Hidden dims the kit, never takes it away:
            its tiles still hover, drag and add. */}
        {m.kit.length === 0 ? (
          <Typography variant="hint">{t("plan.palette.noKit")}</Typography>
        ) : (
          <Stack
            spacing={CONTROLS.gap.wrap}
            sx={isHidden ? { opacity: CONTROLS.plans.ghost.left } : undefined}
          >
            {tiles(m, 1)}
            {twoForms && tiles(m, 2)}
          </Stack>
        )}
      </Box>
    );
  };

  return (
    <Paper
      data-testid="kit-rail"
      sx={{
        p: CONTROLS.pad.box,
        // The head sticks at the scroller's top, so the rail has no padding
        // above it: a gap there would scroll away first.
        pt: 0,
        boxSizing: "border-box",
        width: wide ? "100%" : CONTROLS.plans.rail.w,
        minWidth: 0,
        // As tall as the tab has room, like the cards beside it; a team
        // whose kits need more scrolls here.
        ...FILL_HEIGHT,
        overflowY: "auto",
        ...SCROLL_END,
      }}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {/* No stage, no field: every champion is the
            pool, under one heading — the first five are not set apart. */}
        {/* The heading, one at a time and the filter stay in view while
            the kits scroll. */}
        <Stack
          spacing={CONTROLS.gap.toolbar}
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 1,
            bgcolor: "background.paper",
            pt: CONTROLS.pad.box,
            pb: CONTROLS.pad.tight,
          }}
        >
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
            <TruncatedText
              variant="caps"
              text={t(
                nowhere
                  ? "plan.palette.bench"
                  : live
                    ? "liveRoles.members"
                    : "plan.palette.teamKits",
              )}
              sx={{ flex: 1, minWidth: 0 }}
            />
            {oneTile}
          </Stack>
          {filterBar}
        </Stack>
        {members.map((m, k) => (m.where === "field" ? group(m, k) : null))}
        {!nowhere && !live && members.some((m) => m.where === "bench") && (
          <TruncatedText variant="caps" text={t("plan.palette.bench")} />
        )}
        {members.map((m, k) => (m.where === "bench" ? group(m, k) : null))}
        {members.some((m) => m.where === "absent") && (
          <TruncatedText variant="caps" text={t("plan.palette.absent")} />
        )}
        {members.map((m, k) => (m.where === "absent" ? group(m, k) : null))}
        <TruncatedText variant="caps" text={t("plan.palette.other")} />
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap }}>
          {NODE_KINDS.map((k) =>
            k.create == null ? null : (
              <RailTile
                key={k.kind}
                dragId={`kind:${k.kind}`}
                label={t(k.label)}
                lit={lit != null && lit.kind === k.kind ? litTip : null}
                create={k.create}
                line={k.kind === "if"}
                tip={
                  <Stack>
                    <Typography variant="heading">{t(k.label)}</Typography>
                    {(k.kind === "if" || k.detail) && (
                      <Typography variant="hint">
                        {k.kind === "if"
                          ? hoverMarks(t("plan.palette.ifTip", keywordSlots(t)))
                          : k.detail
                            ? t(k.detail)
                            : null}
                      </Typography>
                    )}
                    <Typography variant="hint">{t("plan.palette.hint")}</Typography>
                  </Stack>
                }
                onAdd={lock != null ? null : onAdd}
              >
                <Box
                  sx={{
                    ...FRAMED,
                    display: "flex",
                    alignItems: "center",
                    height: CONTROLS.plans.skillTile.row,
                    boxSizing: "border-box",
                    px: CONTROLS.pad.dense,
                    bgcolor: "background.default",
                  }}
                >
                  <Keyword>{k.keyword}</Keyword>
                </Box>
              </RailTile>
            ),
          )}
          <InLineTile />
          {RAIL_TARGETS.map((r) => (
            <TargetTile
              key={r.key}
              id={r.key}
              short={t(r.short)}
              label={t(r.label)}
              detail={t(r.detail)}
              target={r.target}
            />
          ))}
        </Stack>
        <TruncatedText variant="caps" text={t("named.title")} />
        <Stack spacing={CONTROLS.gap.wrap} data-testid="rail-named">
          {named.map((n) => (
            <NamedTile
              key={n.id}
              n={n}
              uses={usesOf(n.id)}
              list={named}
              onEdit={() => onEditNamed(n.id)}
            />
          ))}
          <Explainer wrap tip={lock ?? t("named.newDetail")}>
            <Button
              variant="text"
              startIcon={<AddRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
              disabled={lock != null}
              onClick={onNewNamed}
            >
              {t("named.new")}
            </Button>
          </Explainer>
        </Stack>
        {/* The other side of the board: the same ringed faces, no kits —
            only while the preview is ON and shows enemies (with no preview, or no battle, there is
            no other side). The rail's LAST block, so its coming and going
            moves nothing above it. */}
        {previewing && theirs.length > 0 && (
          <TruncatedText variant="caps" text={t("plan.rail.enemies")} />
        )}
        {previewing && theirs.length > 0 && (
          <Stack
            direction="row"
            data-testid="rail-enemies"
            sx={{ flexWrap: "wrap", gap: CONTROLS.gap.wrap, alignItems: "center" }}
          >
            {theirs.map((u) => (
              <RailFace
                key={u.id}
                side="enemy"
                typeId={u.type_id}
                name={fullName(u)}
                unit={u}
                cue={cueOf(u)}
                member={null}
                quiet={dragging != null}
                label={fullName(u)}
                source={sourceOf(u, "enemy")}
              />
            ))}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

/** The plan keywords a hover names, each from the label of the control that shows it:
 *  the catalog writes “{if}” and the hover plate draws it blue. */
function keywordSlots(t: TranslateFn) {
  return {
    if: t("plan.if"),
    in: t("plan.line.in"),
    inIf: t("plan.palette.in"),
    else: t("plan.lane.otherwise"),
    or: t("cond.op.or"),
    cast: nodeKindInfo("cast").keyword,
  };
}

/** How a skill priority's own lines decide whether it fires: the hover of Add IF and
 *  Add IN … IF. The lines alone never show what happens with NO line, how a
 *  skipped skill priority hands on, or how an IF and an IN combine (said where the lines are added, never in a dialog of its own). */
function LineHover(props: { kind: "when" | "in" }) {
  const t = useT();
  const text = (key: I18nKey) => (
    <Typography key={key} variant="body">
      {t(key, keywordSlots(t))}
    </Typography>
  );
  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={{ maxWidth: CONTROLS.tipReadingW }}>
      <Typography variant="heading">
        {t(props.kind === "in" ? "plan.palette.in" : "plan.if")}
      </Typography>
      {props.kind === "when" ? (
        <>
          {text("plan.lineHelp.if")}
          {text("plan.lineHelp.noLine")}
          {text("plan.lineHelp.skip")}
          {text("plan.lineHelp.every")}
          {text("plan.lineHelp.unread")}
          {text("plan.lineHelp.empty")}
        </>
      ) : (
        <>
          {text("plan.lineHelp.in")}
          {text("plan.lineHelp.every")}
          <Typography variant="label">{t("plan.lineHelp.exampleHeading")}</Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "auto minmax(0, 1fr)",
              columnGap: CONTROLS.gap.section,
              rowGap: CONTROLS.gap.wrap,
            }}
          >
            {text("plan.lineHelp.outside")}
            {text("plan.lineHelp.outsideFires")}
            {text("plan.lineHelp.inside")}
            {text("plan.lineHelp.insideFires")}
          </Box>
        </>
      )}
    </Stack>
  );
}

/** The targets the rail offers to drag onto a cast's target chip: only the
 *  two that give a skill priority a look of its own, an IF over its target ("that fits an IF" was a target nobody could find; the others
 *  stay in the chip's pick list). Round, like the chip they land on, and
 *  short beside the skill priorities they sit with. */
const RAIL_TARGETS: {
  key: string;
  short: I18nKey;
  label: I18nKey;
  detail: I18nKey;
  target: TargetPolicy;
}[] = [
  {
    key: "whereIf:enemy",
    short: "plan.palette.enemyIfMid",
    label: "plan.target.enemyWhereOption",
    detail: "plan.target.enemyWhereDetail",
    target: { t: "where", side: "enemy", cond: groupOf() },
  },
  {
    key: "whereIf:ally",
    short: "plan.palette.allyIfMid",
    label: "plan.target.allyWhereOption",
    detail: "plan.target.allyWhereDetail",
    target: { t: "where", side: "ally", cond: groupOf() },
  },
];

function TargetTile({
  id,
  short,
  label,
  detail,
  target,
}: {
  id: string;
  short: string;
  label: string;
  detail: string;
  target: TargetPolicy;
}) {
  const t = useT();
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: `target:${id}`,
    // The drop mints the IF's ids (`onDragEnd`), so the tile's own are a template.
    data: { kind: "target", target, label } satisfies DragData,
  });
  return (
    <HoverCard
      content={
        <Stack>
          <Typography variant="heading">{label}</Typography>
          <Typography variant="hint">{detail}</Typography>
          <Typography variant="hint">{t("plan.palette.targetTip")}</Typography>
        </Stack>
      }
      placement="right"
    >
      <Box
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        className={DRAG_HANDLE_CLASS}
        aria-label={plainName(label)}
        data-testid="rail-target"
        sx={{
          ...FRAMED,
          // Round ends, as the target chip it lands on.
          borderRadius: CONTROLS.plans.skillTile.row / 2,
          display: "flex",
          alignItems: "center",
          height: CONTROLS.plans.skillTile.row,
          maxWidth: "100%",
          boxSizing: "border-box",
          px: CONTROLS.pad.dense,
          bgcolor: "background.default",
          cursor: "grab",
        }}
      >
        <Keyword>{short}</Keyword>
      </Box>
    </HoverCard>
  );
}

/** The rail's IN tile: a skill priority's IN … IF line, dragged onto a skill, A1 or
 *  AUTO skill priority. Drag only — a line belongs to a skill priority, so there is nothing to
 *  append it to; the skill priority's own menu adds one from the keyboard. */
function InLineTile() {
  const t = useT();
  const label = t("plan.palette.in");
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: "inLine",
    data: { kind: "inLine", label } satisfies DragData,
  });
  return (
    <HoverCard
      content={
        <Stack>
          <Typography variant="heading">{label}</Typography>
          <Typography variant="hint">
            {hoverMarks(t("plan.palette.inTip", keywordSlots(t)))}
          </Typography>
        </Stack>
      }
      placement="right"
    >
      <Box
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        className={DRAG_HANDLE_CLASS}
        aria-label={plainName(label)}
        sx={{
          ...FRAMED,
          display: "flex",
          alignItems: "center",
          height: CONTROLS.plans.skillTile.row,
          boxSizing: "border-box",
          px: CONTROLS.pad.dense,
          bgcolor: "background.default",
          cursor: "grab",
        }}
      >
        <Keyword>{t("plan.line.in")}</Keyword>
      </Box>
    </HoverCard>
  );
}

/** One thing the rail offers: an icon that drags into the tree, or appends
 *  on a click or Enter. What it IS waits in the hover — the rail has no room
 *  for names, and the skill priority says it once placed. */
function RailTile({
  dragId,
  label,
  create,
  lit,
  tip,
  onAdd,
  line = false,
  children,
}: {
  /** Unique on the board — never the label: a Mythical's two Metamorphs
   *  share a name, and dnd-kit keeps ONE draggable per id, so dragging the
   *  first form's tile handed over the second's skill priority. */
  dragId: string;
  label: string;
  create: () => PlanNode;
  /** The plan would play THIS on the shown turn: the sentence that says so
   *  (it leads the hover); null = not lit. */
  lit: string | null;
  tip: ReactNode;
  /** null = shown, not added: a member not on this account. */
  onAdd: ((create: () => PlanNode) => void) | null;
  /** The IF tile: dropped ON a skill priority it is that skill priority's IF line. */
  line?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const {
    setNodeRef: dragRef,
    attributes: dragAttrs,
    listeners: dragListeners,
  } = useDraggable({
    id: `new:${dragId}`,
    data: { kind: "new", create, label, ...(line && { line: true }) } satisfies DragData,
    disabled: onAdd == null,
  });
  return (
    <HoverCard
      content={
        lit == null ? (
          tip
        ) : (
          <Stack spacing={CONTROLS.gap.wrap}>
            <Typography variant="heading" sx={{ color: "primary.main" }}>
              {nameMarks(lit)}
            </Typography>
            {tip}
          </Stack>
        )
      }
      placement="right"
    >
      <Box
        ref={dragRef}
        {...dragAttrs}
        {...dragListeners}
        role={onAdd ? "button" : "img"}
        aria-label={onAdd ? t("plan.palette.add", { what: label }) : label}
        onClick={() => onAdd?.(create)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onAdd?.(create);
        }}
        data-lit={lit != null || undefined}
        sx={() => ({
          display: "flex",
          cursor: onAdd ? "grab" : "default",
          touchAction: "none",
          userSelect: "none",
          borderRadius: CONTROLS.badgeRadius,
          // Lit the way the acting face and the fired path are: the primary,
          // as an outline and a halo — neither takes room, so nothing moves.
          ...(lit != null && {
            outline: `${CONTROLS.plans.insert}px solid ${PALETTE_VAR.primary}`,
            boxShadow: `0 0 0 ${CONTROLS.plans.insert * 2}px ${withAlpha(
              PALETTE_VAR.primary,
              CONTROLS.plans.dropRing,
            )}`,
          }),
        })}
      >
        {children}
      </Box>
    </HoverCard>
  );
}

/**
 * A champion's face inside its TURN METER — the one ringed face, ours and
 * theirs. The ring reads the board the preview is on; with no board the face
 * is plain and the ring's box stays reserved, so nothing moves when one
 * loads. Whoever is ACTING is lit the way the verdict's dot is; whoever is
 * due next wears a small mark.
 *
 * It is also the rail's handle: a press hides a champion's kit (ours), a
 * drag carries the unit onto a subject or target chip, and — for a member
 * of an unlocked team — between two other faces to re-order the team.
 */
function RailFace({
  side,
  typeId,
  name,
  nth,
  source,
  unit,
  cue,
  member,
  quiet,
  label,
  expanded,
  onToggle,
  onNudge,
}: {
  side: "ally" | "enemy";
  typeId: number;
  name: string;
  /** Which copy of a fielded twin (none = the only one). */
  nth?: number;
  /** What her face is (`FaceSource`): the card under the rail's words. */
  source: FaceSource;
  unit: BattleUnit | null;
  cue: TurnCue;
  /** Where this member stands in the team (null = not re-orderable). */
  member: number | null;
  /** A drag is in flight: no hovers. */
  quiet: boolean;
  /** The accessible name: what a press does (ours), or who it is (theirs). */
  label: string;
  expanded?: boolean;
  onToggle?: (all: boolean) => void;
  /** Alt+↑/↓ — the re-order's key twin. */
  onNudge?: (dir: -1 | 1) => void;
}) {
  const t = useT();
  const R = CONTROLS.plans.rail;
  const idle = unit == null && member == null;
  const all = useControlMenus();
  const {
    setNodeRef: dragRef,
    attributes: dragAttrs,
    listeners: dragListeners,
    isDragging,
  } = useDraggable({
    id: `face:${side}:${unit?.id ?? champKey(typeId)}`,
    data: { kind: "face", side, member, unit, label: name } satisfies DragData,
    disabled: idle,
  });
  const dead = unit != null && isDead(unit);
  const tm = unit ? Math.round(Math.max(0, Math.min(100, tmPercent(unit.turn_meter)))) : null;
  const face = (portrait: ReactNode) => (
    <Box
      ref={dragRef}
      {...dragAttrs}
      {...dragListeners}
      role="button"
      // The press works whether or not the face can be dragged.
      aria-disabled={undefined}
      aria-label={plainName(label)}
      aria-expanded={expanded}
      data-turn={cue ?? undefined}
      data-tm={tm ?? undefined}
      onClick={onToggle ? (e) => onToggle(e.ctrlKey || e.metaKey) : undefined}
      // Its right-click offers this face or all of them (`allRows`) — a
      // look, so live on a locked team too.
      {...(onToggle
        ? all.bind(
            label,
            allRows(t, onToggle).map((r) => ({ ...r, reads: true })),
          )
        : {})}
      // Keys are the face's own: Enter/Space hide or show, Alt+↑/↓ move. The
      // drag sensor's keyboard pick-up would claim Enter and Space otherwise.
      onKeyDown={(e) => {
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          onNudge?.(e.key === "ArrowUp" ? -1 : 1);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle?.(e.ctrlKey || e.metaKey);
        }
      }}
      sx={() => ({
        position: "relative",
        width: R.box,
        height: R.box,
        flex: "none",
        borderRadius: CONTROLS.circle,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: idle ? (onToggle ? "pointer" : "default") : "grab",
        touchAction: "none",
        userSelect: "none",
        ...(tm != null && {
          background: `conic-gradient(${PALETTE_VAR.primary} ${tm}%, ${PALETTE_VAR.actionSelected} 0)`,
        }),
        ...(cue === "acting" && {
          boxShadow: `0 0 0 ${CONTROLS.plans.insert}px ${withAlpha(
            PALETTE_VAR.primary,
            CONTROLS.plans.dropRing,
          )}`,
        }),
        ...((dead || isDragging || expanded === false) && {
          opacity: CONTROLS.plans.ghost.left,
        }),
      })}
    >
      <Box
        sx={{
          width: R.box - R.ring * 2,
          height: R.box - R.ring * 2,
          borderRadius: CONTROLS.circle,
          bgcolor: "background.paper",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {portrait}
      </Box>
      {/* A plain dot: ⏭ here was also the one-turn drive press in the
          toolbar above, and one glyph meant two things. */}
      {cue === "next" && (
        <Box
          aria-label={t("plan.rail.nextMark")}
          sx={{
            position: "absolute",
            right: 0,
            bottom: 0,
            width: R.mark,
            height: R.mark,
            borderRadius: CONTROLS.circle,
            bgcolor: "background.paper",
            color: "primary.main",
            display: "flex",
          }}
        >
          <FiberManualRecordRounded sx={{ fontSize: R.mark }} />
        </Box>
      )}
      {nth != null && (
        <Typography
          variant="hint"
          sx={{
            position: "absolute",
            left: 0,
            bottom: 0,
            px: CONTROLS.pad.tight,
            borderRadius: CONTROLS.badgeRadius,
            bgcolor: "background.paper",
            lineHeight: R.countLH,
          }}
        >
          {ordinal(t, nth)}
        </Typography>
      )}
    </Box>
  );
  // Her menu stays off the face: its right-click is the rail's own.
  if (quiet)
    return (
      <>
        <ChampFace
          champ={{ typeId }}
          name={name}
          source={{ k: "noCard", why: "silent" }}
          menu={false}
        >
          {face(<Face typeId={typeId} name={name} size={R.face} />)}
        </ChampFace>
        {all.menu}
      </>
    );
  const railWords = (
    <Stack>
      {nth != null && <Typography variant="hint">{champPickLabel(t, name, nth)}</Typography>}
      {unit && (
        <Typography variant="hint">
          {dead
            ? t("preview.dead")
            : t(
                cue === "acting"
                  ? "plan.rail.tmActing"
                  : cue === "next"
                    ? "plan.rail.tmNext"
                    : "plan.rail.tm",
                { tm: tm ?? 0 },
              )}
        </Typography>
      )}
      {onToggle && <Typography variant="hint">{t("plan.rail.pressHides")}</Typography>}
      {onToggle && <Typography variant="hint">{t("gesture.doAll")}</Typography>}
      {member != null && <Typography variant="hint">{t("plan.rail.dragReorders")}</Typography>}
      {unit && <Typography variant="hint">{t("preview.dragToBind")}</Typography>}
    </Stack>
  );
  return (
    <>
      {all.menu}
      {/* What the face does, on its own plate OVER her card
          — her card stays the card she has everywhere. */}
      <ChampFace
        champ={{ typeId }}
        name={name}
        source={source}
        menu={false}
        info={railWords}
        // Opens to the left: on the right it would cover the kit tiles.
        placement="left-start"
      >
        {face(<Face typeId={typeId} name={name} size={R.face} />)}
      </ChampFace>
    </>
  );
}

/**
 * The insert zone BETWEEN two faces of the rail: dropping a face here puts
 * that member in front of `index` (`moveMember`'s "gap"). An overlay on the
 * member's own row, never a sibling — the rail is exactly as tall with it as
 * without — and a target only while a FACE is dragged and would land
 * somewhere new, so a skill tile can never find it.
 */
function FaceGap({
  index,
  edge,
  from,
}: {
  index: number;
  edge: "before" | "after";
  /** The dragged member's place; null = no face drag in flight. */
  from: number | null;
}) {
  const lands = from != null && from !== index && from + 1 !== index;
  const { setNodeRef, isOver } = useDroppable({
    id: `facegap:${index}:${edge}`,
    data: { zone: "face", index } satisfies DropData,
    disabled: !lands,
  });
  const reach = CONTROLS.plans.gapReach;
  return (
    <Box
      ref={setNodeRef}
      sx={(theme) => {
        // Centred on the seam: half the rows' own gap, plus half the reach.
        const off = `calc(-1 * (${theme.spacing(CONTROLS.gap.toolbar / 2)} + ${reach / 2}px))`;
        return {
          position: "absolute",
          left: 0,
          right: 0,
          height: reach,
          ...(edge === "before" ? { top: off } : { bottom: off }),
          display: "flex",
          alignItems: "center",
          pointerEvents: "none",
        };
      }}
    >
      {lands && isOver && (
        <Box
          data-testid="rail-insert-line"
          sx={{
            flex: 1,
            height: CONTROLS.plans.insert,
            borderRadius: CONTROLS.badgeRadius,
            bgcolor: "primary.main",
          }}
        />
      )}
    </Box>
  );
}

// ----------------------------------- tree ------------------------------------

export type TreeCtx = {
  fieldedTeam: FieldedTeam;
  trace: EvalTrace | null;
  /** The skill priorities that chose the move played ahead under the pointer. */
  chosen: ReadonlySet<string> | null;
  input: EvalInput | null;
  /** The condition chips' view of the same context. */
  cond: CondCtx;
  /** The corpus kit of a champion (`src/kits.ts`). */
  kits: (typeId: number) => PlanSkill[];
  /** Members whose skill priorities are hidden in the rail (`memberKey`): their
   *  skill priorities fold (`foldsAway`). */
  hidden: ReadonlySet<string>;
  /** Shows these champions again — a fold row pressed. */
  onShow: (typeIds: number[]) => void;
  /** Each skill priority's number: its place in the order the plan reads them, top
   *  down and into each lane (`walkNodes`). */
  skillPriorityNo: ReadonlyMap<string, number>;
  dragging: DragData | null;
  /** Patches the TEAM (not just the tree). */
  patch: (p: Partial<FieldedTeam>) => void;
  confirm: ReturnType<typeof useConfirm>;
};

/**
 * THE FALL (`fall.tsx`) down a list of skill priorities: every skill priority it passed says why
 * on its own row, the one that fires says so. An IF sends the fall into the
 * lane its condition chose, where the lane's own spine takes it on.
 * `entered` = the fall reached this list at all.
 */
export function Tree({
  path,
  onChange,
  entered,
  ...ctx
}: TreeCtx & {
  /** This list's position in the WHOLE tree (the root's is empty). */
  path: NodePath;
  /** Replaces the whole tree (every list edit is rebuilt from the root). */
  onChange: (nodes: PlanNode[]) => void;
  /** The shown turn's fall reached this list (the root's always does). */
  entered: boolean;
}) {
  const root = ctx.fieldedTeam.plan;
  const list = listAtPath(root, path);
  const t = useT();
  const showGaps = carriesSkillPriority(ctx.dragging);
  // A block cannot go inside itself (`moveNode` refuses): its own lanes'
  // gaps stay dark while it is dragged.
  const d = ctx.dragging;
  const inside = d?.kind === "node" && path.some((seg) => seg.parentId === d.id);
  // Neighbouring skill priorities that fold away share ONE fold row.
  const runs: { at: number; nodes: PlanNode[]; folded: boolean }[] = [];
  list.forEach((node, i) => {
    const folded = foldsAway(node, ctx.hidden);
    const last = runs[runs.length - 1];
    if (folded && last?.folded) last.nodes.push(node);
    else runs.push({ at: i, nodes: [node], folded });
  });
  // The fall down this list: it passes every skill priority until one fires.
  const falls = fallsDown(runs.length, entered && ctx.trace != null, (k) =>
    runs[k].nodes.some((n) => ctx.trace?.fired.has(n.id)),
  );
  return (
    <Stack spacing={CONTROLS.plans.spine.gap}>
      {runs.map(({ at, nodes, folded }, k) => {
        const markY = folded ? CONTROLS.plans.foldRow / 2 : spineMarkY(nodes[0]);
        return (
          <FallRow
            key={nodes[0].id}
            fall={falls[k]}
            markY={markY}
            k={k}
            count={runs.length}
            // A fold row is no skill priority's: nothing arrives as it.
            arrive={folded ? undefined : nodes[0].id}
          >
            {showGaps && <Gap path={path} index={at} off={inside} />}
            {folded ? (
              <FoldRow
                nodes={nodes}
                fall={falls[k]}
                markY={markY}
                trace={ctx.trace}
                chosen={ctx.chosen}
                onShow={ctx.onShow}
              />
            ) : (
              <NodeRow
                node={nodes[0]}
                path={path}
                index={at}
                count={list.length}
                onChange={onChange}
                fall={falls[k]}
                {...ctx}
              />
            )}
          </FallRow>
        );
      })}
      {showGaps ? (
        <Gap path={path} index={list.length} tail off={inside} />
      ) : (
        list.length === 0 &&
        (path.length ? (
          <Typography variant="hint" sx={{ p: CONTROLS.pad.tight }}>
            {t("plan.skillPriorities.emptyNested")}
          </Typography>
        ) : (
          // The ROOT's empty state is a way IN, not a caption:
          // the one press that turns a blank board into a draft
          // stands here, where the eye already is, rather than as a chip in
          // the toolbar. The line under it still says the other two ways.
          <EmptyPlan fieldedTeam={ctx.fieldedTeam} kits={ctx.kits} onChange={ctx.patch} />
        ))
      )}
    </Stack>
  );
}

/** How far down a skill priority its mark on the spine sits: level with the middle of
 *  its head row (`CONTROLS.plans.spine`). */
function spineMarkY(node: PlanNode): number {
  return node.kind === "if" ? CONTROLS.plans.spine.ifY : CONTROLS.plans.spine.leafY;
}

/** A skill priority the tree folds away: a cast of a champion whose skill priorities are hidden
 *  in the rail, or an IF whose lanes hold nothing else. An empty IF stays — it
 *  hides no skill. Only the rail's press folds: the shown turn never does
 * — the fall's marks already say whose turn it is. */
function foldsAway(node: PlanNode, hidden: ReadonlySet<string>): boolean {
  if (node.kind === "cast") return hidden.has(memberKey(node.champ.type_id, node.champ.nth));
  if (node.kind !== "if") return false;
  const inner = [...node.then, ...node.else];
  return inner.length > 0 && inner.every((n) => foldsAway(n, hidden));
}

/** Skill priorities folded away, as one thin row: how many, and the faces of the
 *  champions they cast. A press shows those champions again. It keeps the
 *  preview's marks — the fired path's frame, the chosen ring — so a lit
 *  skill priority is never lost inside a fold. */
function FoldRow({
  nodes,
  fall,
  markY,
  trace,
  chosen,
  onShow,
}: {
  nodes: PlanNode[];
  /** The shown turn's fall through these skill priorities, and where their one mark
   *  on the spine sits (`Tree`). */
  fall: Fall;
  markY: number;
  trace: EvalTrace | null;
  chosen: ReadonlySet<string> | null;
  onShow: (typeIds: number[]) => void;
}) {
  const t = useT();
  const skillPriorities = [...walkNodes(nodes)];
  const champs = [
    ...new Map(
      skillPriorities.flatMap((n) =>
        n.kind === "cast" ? [[champKey(n.champ.type_id), n.champ] as const] : [],
      ),
    ).values(),
  ];
  const fired = skillPriorities.some((n) => trace?.fired.has(n.id));
  const chose = skillPriorities.some((n) => chosen?.has(n.id));
  const label = t("plan.skillPriorities.folded", {
    n: skillPriorities.length,
  });
  // The fold's mark says what the fall did here, as a skill priority's own does: at
  // rest a ring, lit where a skill priority in it fires, passed where the fall ran on.
  const mark = !trace ? (
    <RestMark />
  ) : fired ? (
    <TruthDot value="fire" quiet label={t("plan.row.fires")} />
  ) : fall.above ? (
    <TruthDot value={null} quiet label={t("plan.row.skipped", { why: label })} />
  ) : (
    <TruthDot value="off" quiet label={t("plan.row.notReached")} />
  );
  return (
    <>
      <SpineMark markY={markY}>{mark}</SpineMark>
      <IconLabel label={label} detail={t("plan.skillPriorities.foldedDetail")} bare>
        <Box
          component="button"
          type="button"
          data-testid="plan-fold"
          data-hides={skillPriorities.map((n) => n.id).join(" ")}
          onClick={() => onShow(champs.map((c) => c.type_id))}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            width: "100%",
            minHeight: CONTROLS.plans.foldRow,
            px: CONTROLS.pad.box,
            ...FRAMED,
            borderStyle: "dashed",
            borderColor: fired ? "primary.main" : "divider",
            bgcolor: "transparent",
            color: "text.secondary",
            cursor: "pointer",
            ...(chose && {
              outline: `${CONTROLS.plans.insert}px solid`,
              outlineColor: "primary.light",
            }),
            "&:focus-visible": {
              outline: `${CONTROLS.plans.insert}px solid`,
              outlineColor: "primary.main",
            },
          }}
        >
          {champs.map((c) => (
            // One plate covers several faces; it stays as is.
            <ChampFace
              key={champKey(c.type_id)}
              champ={{ typeId: c.type_id }}
              name={c.name}
              source={{ k: "noCard", why: "hostPlate" }}
              menu={false}
            >
              <Face typeId={c.type_id} name={c.name} size={CONTROLS.plans.faceChip} />
            </ChampFace>
          ))}
          <Typography variant="hint" noWrap>
            {label}
          </Typography>
        </Box>
      </IconLabel>
    </>
  );
}

/** The drop band between two skill priorities — the shared band (`DropGap`) carrying
 *  this board's droppable id and payload. */
function Gap({
  path,
  index,
  tail = false,
  off = false,
}: {
  path: NodePath;
  index: number;
  tail?: boolean;
  off?: boolean;
}) {
  return (
    <DropGap
      id={`gap:${pathKey(path)}:${index}`}
      data={{ zone: "gap", path, index } satisfies DropData}
      tail={tail}
      off={off}
    />
  );
}

type NodeRowProps = TreeCtx & {
  node: PlanNode;
  path: NodePath;
  index: number;
  count: number;
  onChange: (nodes: PlanNode[]) => void;
  /** This IF is the ONE skill priority of its parent's ELSE, drawn as an ELSE IF arm
   *  of that block: no frame of its own, the keyword says ELSE IF. */
  arm?: boolean;
  /** The shown turn's fall through this skill priority (`Tree`). */
  fall: Fall;
};

// A skill priority that acts (cast, A1, AUTO) takes a condition, the rail's IF or IN
// tile, or the IF block around it alone, dropped on it (`skillPriorityTakes`).
const NodeRow = droppable<NodeRowProps>(
  ({ node, dragging, fieldedTeam }) => ({
    id: `step:${node.id}`,
    data: { zone: "step", id: node.id } satisfies DropData,
    disabled: !skillPriorityTakes(dragging, node, fieldedTeam.plan),
  }),
  NodeRowBody,
);

function NodeRowBody({
  node,
  path,
  index,
  count,
  onChange,
  arm = false,
  fall,
  dropRef: skillPriorityDropRef,
  dropOver: skillPriorityOver,
  ...ctx
}: NodeRowProps & DropProps) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  // The cast owner's card, under the chip's own words — as the kit rail's.
  const sourceOf = usePlanFaceSource();
  const lock = useEditLock();
  const { fieldedTeam, trace, confirm, dragging, patch } = ctx;
  const root = fieldedTeam.plan;
  const takesLines = isLineSkillPriority(node);
  const fired = trace?.fired.has(node.id) ?? false;
  // Chose the move played ahead under the pointer. Its own mark — a ring in the
  // primary's LIGHT blue (white read as chrome) — because the preview's fired path (the
  // accent frame) may be lit on the same tree for another moment.
  const chose = ctx.chosen?.has(node.id) ?? false;
  const rowMark = { "data-skill-priority": node.id, "data-chosen": chose ? "true" : undefined };
  const blockedWhy = trace?.blocked.get(node.id);
  const reached =
    trace != null &&
    (fired || blockedWhy != null || (node.kind === "if" && trace.truth.has(node.id)));
  const ghost = dragging?.kind === "node" && dragging.id === node.id;
  const kind = nodeKindInfo(node.kind);
  const clipKind = useClipKind();
  const [menu, setMenu] = useState<MenuAt | null>(null);
  // The corpus text of a cast's skill — what a skill her kit does not hold
  // (a variant without it, a kit not known) still says it was — and of her
  // kit's, which the hover describes (a twin is cast under its own id).
  const textOf = useSkillTexts(
    node.kind === "cast" ? [node.skill, ...ctx.kits(node.champ.type_id).map((s) => s.type_id)] : [],
  );

  const replace = (next: PlanNode) =>
    onChange(mapNodes(root, (n) => (n.id === node.id ? next : n)));
  const nested = nestedIfs(node);
  const remove = async (): Promise<boolean> => {
    if (
      nested > 0 &&
      !(await confirm({
        title: t("plan.row.deleteBranch"),
        detail: t("plan.row.deleteBranchDetail", { n: nested }),
        action: t("common.delete"),
      }))
    )
      return false;
    onChange(removeNode(root, node.id));
    return true;
  };
  const move = (dir: -1 | 1) =>
    onChange(moveNode(root, node.id, path, Math.max(0, Math.min(count - 1, index + dir))));
  const addBelow = () => onChange(insertNode(root, newA1Node(), path, index + 1));
  const nest = () => {
    // Tab: into the previous sibling's THEN lane (at its end).
    const prev = listAtPath(root, path)[index - 1];
    if (!prev || prev.kind !== "if") return;
    onChange(
      moveNode(root, node.id, [...path, { parentId: prev.id, branch: "then" }], prev.then.length),
    );
  };
  const unnest = () => {
    if (path.length === 0) return;
    const parentPath = path.slice(0, -1);
    const parentId = path[path.length - 1].parentId;
    const parentIndex = listAtPath(root, parentPath).findIndex((n) => n.id === parentId);
    onChange(moveNode(root, node.id, parentPath, parentIndex + 1));
  };
  // ---- clipboard: the focused row cuts, copies and pastes (typed) ----
  const copy = () => clipPut({ kind: "step", node });
  // The clipboard is taken only AFTER the removal really happened — the
  // nested-branch confirm can be cancelled, and a cancelled cut must not
  // cost whatever was copied before it.
  const cut = async () => {
    if (await remove()) clipPut({ kind: "step", node });
  };
  const paste = () => {
    const item = clipTake();
    // A copied line lands ON this skill priority, under its other lines.
    if (item?.kind === "line") {
      if (isLineSkillPriority(node)) replace(withLine(node, item.line));
      return;
    }
    if (item?.kind !== "step") return;
    const bound = rebindNodes([item.node], (t) => fieldedCopies(fieldedTeam, t))[0];
    patch({ plan: insertNode(root, bound, path, index + 1) });
  };
  /** One more of this skill priority, right below it. The same two refreshes a paste
   *  gets — FRESH IDS (ids are unique within a tree, and this lands in the
   *  same one) and the champion rebind — with the clipboard left alone. */
  const duplicate = () => {
    const fresh = reassignIds([structuredClone(node)])[0];
    const bound = rebindNodes([fresh], (t) => fieldedCopies(fieldedTeam, t))[0];
    patch({ plan: insertNode(root, bound, path, index + 1) });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    boardRowKey(e, {
      locked: lock != null,
      copy,
      menu: setMenu,
      cut: () => void cut(),
      paste,
      move,
      remove: () => void remove(),
      enter: addBelow,
      tab: (back) => (back ? unnest() : nest()),
    });
  };
  // ---- a cast's or an A1's own lines (`SkillPriorityLine`) ----
  const lines = isLineSkillPriority(node) ? (node.lines ?? []) : [];
  const setLines = (next: SkillPriorityLine[]) => {
    if (!isLineSkillPriority(node)) return;
    const copy: typeof node = { ...node, lines: next };
    if (!next.length) delete copy.lines;
    replace(copy);
  };
  // Wrap in IF / Move onto its skill priority undo each other: a skill priority whose one line
  // is IF c is the block IF c around that skill priority, said on the skill priority.
  const wrappable = wrapsInIf(node);
  const wrap = () => {
    const wrapped = skillPriorityIntoIf(node);
    if (!wrapped) return;
    // In its own list only: the IF holds a skill priority with this one's id, and a
    // walk into the new IF would wrap it again, without end.
    onChange(
      replaceListAtPath(
        root,
        path,
        listAtPath(root, path).map((n) => (n.id === node.id ? wrapped : n)),
      ),
    );
  };
  const ontoable = onlySkillPriorityOf(node) != null;
  const moveOnto = () => {
    const onto = ifOntoSkillPriority(node);
    if (onto) replace(onto);
  };
  // ELSE → ELSE IF: the ELSE's skill priorities become the THEN of a new IF in its place.
  // An ELSE that already is one IF is an ELSE IF.
  const elseIfable = node.kind === "if" && elseStands(node) && !elseIsIf(node);
  /** The IF a "that fits an IF" target carries — named whole from this menu. */
  const targetIf = "target" in node ? targetCond(node.target) : null;
  const toElseIf = () => {
    if (node.kind !== "if") return;
    const { elseOpen: _was, ...rest } = node;
    replace({ ...rest, else: [{ ...newIfNode(), then: node.else }] });
  };
  const pickRow = (f: () => void) => () => {
    setMenu(null);
    f();
  };
  // Read on every render: `useClipKind` above re-renders this row when the
  // clipboard changes.
  const lineInClip = clipKind === "line" ? clipLineKind() : null;
  const skillPriorityNo = ctx.skillPriorityNo.get(node.id);
  const menuTitle =
    skillPriorityNo != null
      ? t("plan.menu.title", { keyword: kind.keyword, n: skillPriorityNo })
      : t("plan.menu.titleBare", { keyword: kind.keyword });
  // The skill priority is a thing with a menu: its right-click and the hover outline.
  const menuProps = rowMenuProps(menuTitle, setMenu);
  const nestable = listAtPath(root, path)[index - 1]?.kind === "if";
  const pasteAt = (at: number) => () => {
    const item = clipTake();
    if (item?.kind !== "step") return;
    const bound = rebindNodes([item.node], (t) => fieldedCopies(fieldedTeam, t))[0];
    patch({ plan: insertNode(root, bound, path, at) });
  };
  // THE skill priority's menu (`RowMenu`): one shape for every kind of skill priority.
  const clipMenu = (
    <RowMenu
      at={menu}
      onClose={() => setMenu(null)}
      heading={menuTitle}
      name={node.kind === "cast" ? node.champ.name : undefined}
      add={
        takesLines
          ? [
              <MenuRow
                key="addWhen"
                icon={<MenuIcon of="addIf" />}
                label={t("plan.line.addIf")}
                detail={t("plan.line.addIfDetail")}
                hover={<LineHover kind="when" />}
                onClick={pickRow(() => setLines([...lines, newWhenLine()]))}
              />,
              <MenuRow
                key="addIn"
                icon={<MenuIcon of="addInIf" />}
                label={t("plan.line.addIn")}
                detail={t("plan.line.addInDetail", keywordSlots(t))}
                hover={<LineHover kind="in" />}
                onClick={pickRow(() => setLines([...lines, newInLine()]))}
              />,
            ]
          : undefined
      }
      change={
        node.kind === "if"
          ? [
              ...nameWholeRow(t, ctx.cond, node.cond, lock, pickRow),
              <MenuRow
                key="onto"
                icon={<MenuIcon of="moveOntoStep" />}
                label={t("plan.line.moveOnto")}
                detail={t(
                  ontoable ? "plan.line.moveOntoDetail" : "plan.line.moveOntoOff",
                  keywordSlots(t),
                )}
                disabled={!ontoable}
                onClick={pickRow(moveOnto)}
              />,
              <MenuRow
                key="elseIf"
                icon={<MenuIcon of="makeElseIf" />}
                label={t("plan.lane.toElseIf")}
                detail={t(
                  elseIfable ? "plan.lane.toElseIfDetail" : "plan.lane.toElseIfOff",
                  keywordSlots(t),
                )}
                disabled={!elseIfable}
                onClick={pickRow(toElseIf)}
              />,
            ]
          : targetIf
            ? nameWholeRow(t, ctx.cond, targetIf, lock, pickRow)
            : undefined
      }
      arrange={[
        ...moveRows(t, {
          first: index === 0,
          last: index >= count - 1,
          keys: true,
          move: (by) => pickRow(() => move(by))(),
        }),
        <MenuRow
          key="in"
          icon={<MenuIcon of="moveIn" />}
          label={t("cond.move.in")}
          detail={t(nestable ? "plan.menu.inDetail" : "plan.menu.inOff", keywordSlots(t))}
          disabled={!nestable}
          trailing={<MenuHint>{t("plan.menu.inKey")}</MenuHint>}
          onClick={pickRow(nest)}
        />,
        <MenuRow
          key="out"
          icon={<MenuIcon of="moveOut" />}
          label={t("cond.move.out")}
          detail={t(path.length > 0 ? "plan.menu.outDetail" : "plan.menu.outOff", keywordSlots(t))}
          disabled={path.length === 0}
          trailing={<MenuHint>{t("plan.menu.outKey")}</MenuHint>}
          onClick={pickRow(unnest)}
        />,
      ]}
      clip={{
        cut: () => void cut(),
        copy,
        // A copied line lands ON this skill priority, under its other lines; a copied
        // skill priority above or below it; anything else not here.
        paste:
          lineInClip && takesLines
            ? {
                onto: paste,
                label: t(lineInClip === "in" ? "plan.line.pasteIn" : "plan.line.pasteIf"),
                detail: t("plan.line.pasteDetail"),
              }
            : clipKind === "step"
              ? { above: pasteAt(index), below: pasteAt(index + 1) }
              : { why: t("plan.menu.pasteNoSkillPriority") },
        duplicate,
      }}
      onOff={{
        off: node.off === true,
        label: t(node.off ? "plan.row.switchOn" : "plan.row.switchOff"),
        run: () => switchSkillPriority(false),
        all: () => switchSkillPriority(true),
      }}
      del={{ label: t("plan.menu.delete"), run: () => void remove() }}
    />
  );

  const status = (() => {
    if (!trace) return null;
    if (fired)
      return (
        // The lit dot alone: the word waits in its hover.
        <TruthDot
          value="fire"
          quiet
          label={node.kind === "if" ? undefined : t("plan.row.fires")}
          tip={node.kind === "cast" ? castTip(t, node, trace) : undefined}
        />
      );
    // A skipped skill priority's reason lives in the dot's hover: twelve skill priorities read
    // "skipped · not X's turn" eleven times over.
    if (blockedWhy)
      return (
        <TruthDot
          value={null}
          quiet
          label={t("plan.row.skipped", { why: reasonText(t, blockedWhy) })}
          tip={skipTip(t, node, trace, fieldedTeam.named)}
        />
      );
    if (node.kind === "if") {
      const v = trace.truth.get(node.id);
      return v === undefined ? (
        <TruthDot value="off" quiet label={t("plan.row.notReached")} />
      ) : (
        // The colour says it: the word waits in the hover, like "fires".
        <TruthDot
          value={v}
          quiet
          label={t(verdictKey(v))}
          tip={groupTip(t, node.cond, trace, fieldedTeam.named)}
        />
      );
    }
    return <TruthDot value="off" quiet label={t("plan.row.notReached")} />;
  })();

  // THE FALL: the skill priority's dot is its mark on the spine, and a skill priority the fall
  // passed says why on its row. An ELSE IF arm
  // stands inside its block's frame, off the spine: its dot stays on its row.
  const spined = !arm;
  const spineMark = spined ? (
    <SpineMark markY={spineMarkY(node)}>{status ?? <RestMark />}</SpineMark>
  ) : null;
  // Only WHY a skill priority was passed is spelled: that it fires, and an IF's
  // truth, the mark's colour says, and the spine
  // stopping there says it again. "Not X's turn" is not spelled on every row
  // either: it says it in the skill priority's mark's hover.
  const turnWhy = blockedWhy != null && "turn" in blockedWhy && blockedWhy.turn === true;
  const word =
    trace && fall.above && !fired && blockedWhy && !turnWhy ? (
      // It gives way first, down to a few words: the chips that say what
      // the skill priority does keep theirs, and the whole reason is the mark's hover.
      <TruncatedText
        variant="warn"
        sx={{ minWidth: CONTROLS.plans.spine.reasonMin, flexShrink: CONTROLS.plans.chip.yields }}
        text={reasonText(t, blockedWhy)}
      />
    ) : null;
  const said = spined ? word : status;

  /** "… on" — the arrow between what is cast and whom it lands on. */
  const castArrow = (
    <IconLabel label={t("plan.cast.arrow")}>
      <EastRounded sx={{ fontSize: CONTROLS.actionGlyph, color: "text.secondary", flex: "none" }} />
    </IconLabel>
  );
  const handle = (
    <DragGrip
      id={`node:${node.id}`}
      data={{ kind: "node", id: node.id } satisfies DragData}
      label={t("plan.row.dragSkillPriority", { keyword: kind.keyword })}
      number={ctx.skillPriorityNo.get(node.id)}
    />
  );
  // ONE line, never wrapped: a chip with words gives way (its label
  // ellipses) before the row grows — a row that wraps is re-measured by
  // dnd-kit mid-drag and the drop lands on the wrong skill priority.
  const lineSx = {
    alignItems: "center",
    gap: CONTROLS.gap.toolbar,
    flexWrap: "nowrap",
    minWidth: 0,
    px: CONTROLS.pad.box,
    minHeight: CONTROLS.plans.nodeRow,
    "&:focus-visible": {
      outline: `${CONTROLS.plans.insert}px solid`,
      outlineColor: "primary.main",
    },
  } as const;
  // The skill priority's FRAME — around its row, and around its own lines when it
  // carries any.
  const frameSx = {
    ...FRAMED,
    borderColor: fired ? "primary.main" : "divider",
    ...(ghost && { opacity: CONTROLS.plans.ghost.left }),
    ...(trace && !reached && !fired && !chose && { opacity: CONTROLS.plans.ghost.left + 0.25 }),
    // Switched off: dimmed whether or not a preview is on.
    ...(node.off && { opacity: CONTROLS.dimmedOpacity }),
    // An outline: the ring takes no room, so lighting a skill priority moves nothing.
    ...(chose && {
      outline: `${CONTROLS.plans.insert}px solid`,
      outlineColor: "primary.light",
    }),
    // A condition held over the row lands here as its IF.
    ...(skillPriorityOver && {
      outline: `${CONTROLS.plans.insert}px solid`,
      outlineColor: "primary.main",
    }),
  } as const;
  const rowSx = { ...lineSx, ...frameSx } as const;
  // A skill priority on the spine wears no frame: the spine
  // and its mark hold the list together. The skill priority that fires is lit.
  const leafFrameSx = {
    ...frameSx,
    borderColor: fired ? "primary.main" : "transparent",
    ...(fired && {
      bgcolor: withAlpha(PALETTE_VAR.primary, CONTROLS.plans.chip.fill),
      [SKILL_PRIORITY_TINT_VAR]: withAlpha(PALETTE_VAR.primary, CONTROLS.plans.chip.fill),
    }),
  } as const;
  // Off, the skill priority stays and the plan skips it (`evaluatePlan`). `all` is the
  // app's gesture for every sibling: the skill priorities of the same list.
  const switchSkillPriority = (all: boolean) => {
    const off = !node.off;
    const ids = new Set(all ? listAtPath(root, path).map((n) => n.id) : [node.id]);
    onChange(mapNodes(root, (n) => (ids.has(n.id) ? withOff(n, off) : n)));
  };
  const offSwitch = (
    <OffSwitch
      off={node.off === true}
      onLabel={t("plan.row.switchOn")}
      offLabel={t("plan.row.switchOff")}
      detail={t("plan.row.switchOffDetail")}
      onSwitch={switchSkillPriority}
    />
  );
  // The ⋯ opens the menu a right-click opens.
  const moreBtn = <RowMore onOpen={setMenu} />;
  // Its bin, which its menu also holds: drawn where the card shows the row
  // buttons.
  const removeBtn = <RowBin row label={t("plan.menu.delete")} onClick={() => void remove()} />;
  const leafSx = { ...lineSx, ...leafFrameSx, ...REVEALS_ON_ROW } as const;
  /** The target's IF under the row, when the target is one that fits. */
  const aimOf = (target: TargetPolicy, set: (t: TargetPolicy) => void) =>
    target.t === "where" && target.cond ? (
      <TargetLine target={target} cond={target.cond} onChange={set} ctx={ctx} />
    ) : undefined;
  /** A leaf skill priority's row — alone, or framed with its own lines under it.
   *  The row takes a condition dropped on it as an IF. */
  const leaf = (ariaLabel: string, children: ReactNode, aim?: ReactNode) => {
    const framed = lines.length > 0 || aim != null;
    const row = (
      <Stack
        ref={skillPriorityDropRef}
        direction="row"
        role="group"
        aria-label={ariaLabel}
        tabIndex={0}
        {...(framed ? {} : { ...rowMark, ...menuProps })}
        onKeyDown={onKeyDown}
        sx={framed ? { ...lineSx, ...REVEALS_ON_ROW } : leafSx}
      >
        {children}
      </Stack>
    );
    return (
      <>
        {spineMark}
        {framed ? (
          <Stack {...rowMark} {...menuProps} sx={leafFrameSx}>
            {row}
            {aim}
            {lines.length > 0 && (
              <SkillPriorityLines
                skillPriorityId={node.id}
                lines={lines}
                onChange={setLines}
                ctx={ctx}
                wrap={{ able: wrappable, run: wrap }}
              />
            )}
          </Stack>
        ) : (
          row
        )}
        {clipMenu}
      </>
    );
  };

  // Field-less leaves (TURN, BEST, END) are one shared row: keyword + what it
  // does. TURN and BEST act, so they carry lines as a cast does; END none.
  if (node.kind === "auto" || node.kind === "best" || node.kind === "giveup") {
    return leaf(
      t("plan.row.groupSkillPriority", { keyword: kind.keyword }),
      <>
        {handle}
        <Keyword>{kind.keyword}</Keyword>
        <TruncatedText
          variant="body"
          component="p"
          text={
            node.kind === "auto" && node.rest
              ? t("plan.kind.autoRestDetail")
              : kind.detail
                ? t(kind.detail)
                : ""
          }
        />
        {node.kind === "auto" && (
          // How long the game's Auto plays: this turn, or the rest of the
          // battle.
          <ChoiceChip
            ariaLabel={t("plan.auto.spanAria")}
            label={t(node.rest ? "plan.auto.span.rest" : "plan.auto.span.turn")}
            compact
            options={(["turn", "rest"] as const).map((k) => ({
              key: k,
              label: t(`plan.auto.span.${k}`),
              lead: t(`plan.auto.span.${k}Detail`),
            }))}
            value={node.rest ? "rest" : "turn"}
            onPick={(k) => {
              const { rest: _was, ...kept } = node;
              replace(k === "rest" ? { ...kept, rest: true } : kept);
            }}
          />
        )}
        {node.kind === "best" && (
          // What BEST aims for: the place's own score unless picked here.
          <ChoiceChip
            ariaLabel={t("plan.best.aimAria")}
            label={t(`plan.best.aim.${node.aim ?? "place"}`)}
            compact
            options={(["place", ...AIMS] as const).map((k) => ({
              key: k,
              label: t(`plan.best.aim.${k}`),
              lead: t(`plan.best.aim.${k}Detail`),
            }))}
            value={node.aim ?? "place"}
            onPick={(k) => {
              const { aim: _was, ...rest } = node;
              const aim = AIMS.find((a) => a === k);
              replace(aim ? { ...rest, aim } : rest);
            }}
          />
        )}
        <Box sx={{ flex: 1 }} />
        {said}
        {offSwitch}
        {removeBtn}
        {moreBtn}
      </>,
    );
  }

  if (node.kind === "a1") {
    return leaf(
      t("plan.row.a1Group"),
      <>
        {handle}
        <Explainer tip={t("plan.a1.lead")}>
          <Box component="span" sx={{ display: "inline-flex", flex: "none" }}>
            <Keyword>A1</Keyword>
          </Box>
        </Explainer>
        {castArrow}
        <TargetChip
          target={node.target}
          skillSide={undefined}
          nodeId={node.id}
          onChange={(target) => replace({ ...node, target })}
          ctx={ctx}
        />
        <Box sx={{ flex: 1 }} />
        {said}
        {offSwitch}
        {removeBtn}
        {moreBtn}
      </>,
      aimOf(node.target, (target) => replace({ ...node, target })),
    );
  }

  if (node.kind === "cast") {
    const kit = ctx.kits(node.champ.type_id);
    const at = planSkillIndex(kit, node.skill);
    const copies = fieldedCopies(fieldedTeam, node.champ.type_id);
    const side = kit[at]?.side ?? null;
    // Not in her kit: the skill as the plan named it — its slot, its name.
    const lostLabel = lostSkillLabel(t, node.skill);
    const lostNamed = lostSkillLabel(
      t,
      node.skill,
      corpusSkillName(textOf(node.skill)?.name, node.skill),
    );
    const ownerOptions: Choice[] | undefined =
      copies > 1
        ? [
            {
              key: "",
              label: nameMarks(t("plan.cast.anyCopy", { name: markName(node.champ.name) })),
              detail: t("plan.cast.anyCopyDetail"),
            },
            ...Array.from({ length: copies }, (_, i) => ({
              key: String(i + 1),
              label: champPickLabel(t, node.champ.name, i + 1),
              detail: t("plan.cast.nthDetail", { ordinal: ordinal(t, i + 1) }),
            })),
          ]
        : undefined;
    return leaf(
      t("plan.row.castGroup"),
      <>
        {handle}
        {/* WHO, then WHAT: the owner's face (a bound copy its ordinal beside
            it), then the skill as its tile and its slot. */}
        <ChoiceChip
          ariaLabel={t("plan.cast.ownerAria")}
          // The chip IS her face: the portrait in it opens nothing more.
          icon={
            <ChampFace
              champ={{ typeId: node.champ.type_id }}
              name={node.champ.name}
              source={{ k: "noCard", why: "inCard" }}
              menu={false}
            >
              <Face
                typeId={node.champ.type_id}
                name={node.champ.name}
                size={CONTROLS.plans.skillTile.row}
              />
            </ChampFace>
          }
          label={node.champ.nth ? ordinal(t, node.champ.nth) : null}
          compact
          face={{
            champ: { typeId: node.champ.type_id },
            name: node.champ.name,
            source: sourceOf(node.champ, "ally"),
          }}
          options={ownerOptions}
          value={node.champ.nth ? String(node.champ.nth) : ""}
          onPick={(k) =>
            replace({
              ...node,
              champ: {
                type_id: node.champ.type_id,
                name: node.champ.name,
                ...(k === "" ? {} : { nth: Number(k) }),
              },
            })
          }
          tip={
            <Stack>
              <Typography variant="heading">
                {champPickLabel(t, node.champ.name, node.champ.nth)}
              </Typography>
              <Typography variant="hint">
                {copies > 1
                  ? t("plan.cast.copiesTip")
                  : nameMarks(t("plan.cast.singleTip", { name: markName(node.champ.name) }))}
              </Typography>
            </Stack>
          }
          tone={
            castsNowhere(fieldedTeam, ctx.input?.allies ?? null, node.champ.type_id)
              ? "bad"
              : "plain"
          }
        />
        {/* The skill IS its tile and its slot ("A2"): the name is the game's
              and long, so it waits in the hover (and in the chip's accessible
              name). The chip opens the skill picker. */}
        <ChoiceChip
          ariaLabel={t("plan.cast.skillAria", {
            name: at >= 0 ? kitSkillName(kit, at) : lostNamed,
          })}
          icon={
            at >= 0 ? (
              <SkillTile skills={kit} index={at} size={CONTROLS.plans.skillTile.row} labelled />
            ) : (
              <GameIcon
                kind="skill"
                id={node.skill}
                size={CONTROLS.plans.skillTile.row}
                fallback=""
              />
            )
          }
          label={at >= 0 ? skillSlot(kit, at) : lostLabel}
          compact
          tone={at >= 0 ? "plain" : "bad"}
          options={kit.map((s, si) => ({
            key: String(s.type_id),
            label: kitSkillName(kit, si),
            group: formKeyOf(kit, si) ? t(formKeyOf(kit, si)!) : undefined,
            icon: <SkillTile skills={kit} index={si} size={CONTROLS.plans.skillTile.row} />,
          }))}
          value={String(kit[at]?.type_id ?? node.skill)}
          // Switching the skill keeps a target the new skill can take, and
          // re-seeds one it cannot on the new skill's side — an enemy policy
          // left on an ally skill is the cast that ends fights.
          onPick={(k) => {
            const picked = kit.find((s) => s.type_id === Number(k));
            const side = picked?.side ?? null;
            if (targetFitsSide(node.target, side, picked?.excludesSelf)) {
              replace({ ...node, skill: Number(k) });
              return;
            }
            const fresh = newCastForSide(node.champ, Number(k), side, picked?.excludesSelf);
            if (fresh.kind === "cast")
              replace({ ...node, skill: fresh.skill, target: fresh.target });
          }}
          tip={
            at >= 0 ? (
              skillTip(
                t,
                node.champ.name,
                kit,
                at,
                textOf(kit[at].type_id)?.description,
                cooldownLine(t, kit[at], node.champ, ctx),
              )
            ) : (
              <Stack>
                <Typography variant="heading">
                  {nameMarks(
                    t("plan.skill.heading", {
                      name: markName(node.champ.name),
                      skill: markName(lostNamed),
                    }),
                  )}
                </Typography>
                <Typography variant="hint">{t("plan.cast.unknownSkillTip")}</Typography>
                {skillText(textOf(node.skill)?.description, node.skill)}
              </Stack>
            )
          }
        />
        {castArrow}
        <TargetChip
          target={node.target}
          skillSide={side ?? undefined}
          excludesSelf={kit[at]?.excludesSelf}
          nodeId={node.id}
          onChange={(target) => replace({ ...node, target })}
          ctx={ctx}
        />
        <Box sx={{ flex: 1 }} />
        {said}
        {offSwitch}
        {removeBtn}
        {moreBtn}
      </>,
      aimOf(node.target, (target) => replace({ ...node, target })),
    );
  }

  // IF — or an ELSE IF arm of the block above it.
  const setCond = (cond: CondGroup) => replace({ ...node, cond });
  // An ELSE that is ONE IF reads as the next arm of this block (ELSE IF), not
  // as a block nested in a lane. Only the drawing changes. While a skill priority is
  // dragged the lane stands open, so its gaps are there to drop on.
  const chain = elseIsIf(node) && !carriesSkillPriority(dragging) ? node.else[0] : null;
  const ifTruth = trace?.truth.get(node.id);
  const thenEntered = fall.above && ifTruth === true;
  const elseEntered = fall.above && ifTruth === false;
  const hasElse = elseStands(node) || carriesSkillPriority(dragging);
  return (
    <>
      {spineMark}
      <Stack
        role="group"
        aria-label={t("plan.row.ifGroup")}
        tabIndex={0}
        {...rowMark}
        {...menuProps}
        onKeyDown={onKeyDown}
        sx={{
          ...rowSx,
          alignItems: "stretch",
          py: CONTROLS.pad.tight,
          gap: CONTROLS.gap.wrap,
          // An arm stands in its block's frame, a dashed rule above it in the
          // frame's own gold. Its colour is named on the TOP side, after the
          // side is drawn: `borderColor` already stands earlier in this object
          // (rowSx), so a later `borderTop` reset the top to the text's white.
          ...(arm && {
            border: 0,
            borderRadius: 0,
            borderTop: CONTROLS.hairline,
            borderTopStyle: "dashed",
            borderTopColor: fired ? "primary.main" : "divider",
            px: 0,
          }),
          // The IF's own bin answers its HEAD row, not the whole block — the
          // block holds other skill priorities and their bins. The block takes the
          // focus, so the head hears that through its parent.
          [`&:focus-visible > .${IF_HEAD} .${ROW_REVEAL_CLASS}`]: { visibility: "visible" },
          [`&:focus-visible > .${IF_HEAD} .${ROW_REST}`]: { visibility: "hidden" },
        }}
      >
        <NotedHead
          className={IF_HEAD}
          lead={handle}
          note={node.note ?? ""}
          noteAria={t("plan.if.noteAria")}
          onNote={(text) => replace(withNote(node, text))}
          tail={
            <>
              {said}
              {offSwitch}
              {removeBtn}
              {moreBtn}
            </>
          }
        />
        {/* The condition reads DOWN — a rail per group, a row per term — or
            ACROSS, as the Steps card's toggle says (`CondCtx.across`). */}
        {/* IF · THEN · OTHERWISE stand SIDE BY SIDE where they fit and wrap
            below where they do not. A lane grows to
            fill its line, so one that wrapped is as wide as it always was. */}
        <Stack
          direction="row"
          sx={{ flexWrap: "wrap", alignItems: "stretch", gap: CONTROLS.gap.wrap, minWidth: 0 }}
        >
          {/* IF heads its own cell, like THEN and OTHERWISE: the three
              keywords stand on one line and the cells stretch to one height. */}
          <Box sx={{ ...IF_CELL, flex: "0 1 auto" }}>
            <Stack direction="row" sx={IF_CELL_HEAD}>
              <Keyword>{arm ? t("plan.lane.elseIf") : t("plan.if")}</Keyword>
            </Stack>
            <GroupChips group={node.cond} onChange={setCond} ctx={ctx.cond} />
          </Box>
          <Lane
            branch="then"
            node={node}
            path={path}
            onChange={onChange}
            ctx={ctx}
            entered={thenEntered}
            // Until an ELSE stands, its adds wait in THEN's head, right-aligned:
            // no empty column for a lane that is not there.
            tail={
              hasElse ? undefined : (
                <Explainer wrap tip={lock}>
                  <Stack direction="row">
                    <Button
                      variant="text"
                      color="inherit"
                      startIcon={<AddRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
                      disabled={lock != null}
                      onClick={() => replace({ ...node, elseOpen: true })}
                    >
                      {t("plan.lane.addOtherwise")}
                    </Button>
                    <Button
                      variant="text"
                      color="inherit"
                      startIcon={<AddRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
                      disabled={lock != null}
                      onClick={() => replace({ ...node, else: [newIfNode()] })}
                    >
                      {t("plan.lane.addElseIf")}
                    </Button>
                  </Stack>
                </Explainer>
              )
            }
          />
          {!chain && hasElse && (
            <Lane
              branch="else"
              node={node}
              path={path}
              onChange={onChange}
              ctx={ctx}
              entered={elseEntered}
              // An ELSE opened and still empty goes with its bin; one holding
              // skill priorities goes when its skill priorities do.
              onRemove={
                node.elseOpen && node.else.length === 0
                  ? () => {
                      const { elseOpen: _was, ...rest } = node;
                      replace(rest);
                    }
                  : undefined
              }
            />
          )}
        </Stack>
        {chain && (
          <NodeRow
            node={chain}
            path={[...path, { parentId: node.id, branch: "else" }]}
            index={0}
            count={1}
            onChange={onChange}
            arm
            fall={{ above: elseEntered, below: false }}
            {...ctx}
          />
        )}
      </Stack>
      {clipMenu}
    </>
  );
}

/**
 * A skill priority's OWN lines, under its row, laid out as they read: a keyword
 * column, the condition beside it, the line's switch, bin and ⋯ at the far
 * right. `IF cond`, or `IN phase` over `IF cond`. An IN's IF with no line on
 * wears a "never" chip: never in that phase — its lines switched off are
 * never, kept. Each line reads its truth on the shown turn and turns off
 * like any line.
 */
function SkillPriorityLines({
  skillPriorityId,
  lines,
  onChange,
  ctx,
  wrap,
}: {
  /** The skill priority these lines are on — what a dragged line says it left. */
  skillPriorityId: string;
  lines: SkillPriorityLine[];
  onChange: (lines: SkillPriorityLine[]) => void;
  ctx: TreeCtx;
  /** The skill priority's Wrap in IF: whether it can, and doing it. */
  wrap: { able: boolean; run: () => void };
}) {
  return lines.map((l, i) => (
    <SkillPriorityLineRow
      key={l.id}
      skillPriorityId={skillPriorityId}
      lines={lines}
      index={i}
      onChange={onChange}
      ctx={ctx}
      wrap={wrap}
    />
  ));
}

/**
 * ONE of a skill priority's own lines: a row of its own, with
 * the verbs a condition's line has. It takes the focus: Ctrl+C / X / V copy,
 * cut and paste a line below it, Alt+↑/↓ move it among the skill priority's lines,
 * Delete removes it; a right-click, its ⋯ and the Menu key open its menu.
 * Its note stands in the dashed rule it starts at (`RuleNote`).
 */
function SkillPriorityLineRow({
  skillPriorityId,
  lines,
  index: i,
  onChange,
  ctx,
  wrap,
}: {
  skillPriorityId: string;
  lines: SkillPriorityLine[];
  index: number;
  onChange: (lines: SkillPriorityLine[]) => void;
  ctx: TreeCtx;
  wrap: { able: boolean; run: () => void };
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  const lock = useEditLock();
  const l = lines[i];
  const clipKind = useClipKind();
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const noteRef = useRef<HTMLInputElement | null>(null);
  const set = (next: SkillPriorityLine) => onChange(lines.map((x, j) => (j === i ? next : x)));
  const insertAt = (at: number, line: SkillPriorityLine) =>
    onChange([...lines.slice(0, at), line, ...lines.slice(at)]);
  const insertBelow = (line: SkillPriorityLine) => insertAt(i + 1, line);
  const remove = () => onChange(lines.filter((_, j) => j !== i));
  const move = (dir: -1 | 1) => {
    const to = i + dir;
    if (to < 0 || to >= lines.length) return;
    const next = [...lines];
    [next[i], next[to]] = [next[to], next[i]];
    onChange(next);
  };
  const copy = () => clipPut({ kind: "line", line: l });
  const cut = () => {
    copy();
    remove();
  };
  const pasteAt = (at: number) => () => {
    const item = clipTake();
    if (item?.kind === "line") insertAt(at, item.line);
  };
  const paste = pasteAt(i + 1);
  // One more of this line, right below it: fresh ids, the clipboard alone.
  const duplicate = () => insertBelow(freshLineIds(structuredClone(l)));
  const onKeyDown = (e: React.KeyboardEvent) => {
    const own = boardRowKey(e, {
      locked: lock != null,
      copy,
      menu: setMenu,
      cut,
      paste,
      move,
      remove,
    });
    if (own) e.stopPropagation();
  };
  const truth = ctx.trace?.truth.get(l.id);
  // A keyword cell stands level with its rail's first line.
  const cell = {
    display: "flex",
    alignItems: "center",
    height: CONTROLS.plans.condRail.term,
  };
  const rail = (group: CondGroup, onRail: (g: CondGroup) => void) => (
    <Box sx={{ minWidth: 0 }}>
      <GroupChips group={group} onChange={onRail} ctx={ctx.cond} />
    </Box>
  );
  const pick = (f: () => void) => () => {
    setMenu(null);
    f();
  };
  const focusNote = () => {
    setMenu(null);
    // After the menu has handed the focus back to where it came from.
    setTimeout(() => noteRef.current?.focus(), 0);
  };
  const menuTitle = t(l.t === "when" ? "plan.line.title" : "plan.line.titleIn");
  const switchLine = (all: boolean) =>
    onChange(lines.map((x, j) => (all || j === i ? withOff(x, !l.off) : x)));
  return (
    <>
      <Box
        role="group"
        aria-label={t("plan.line.aria")}
        tabIndex={0}
        data-line={l.id}
        data-arrive={l.id}
        onKeyDown={onKeyDown}
        {...rowMenuProps(menuTitle, setMenu)}
        sx={{
          position: "relative",
          display: "grid",
          gridTemplateColumns: "auto minmax(0, 1fr) auto",
          alignItems: "start",
          gap: CONTROLS.gap.toolbar,
          minWidth: 0,
          px: CONTROLS.pad.box,
          py: CONTROLS.pad.tight,
          "&:focus-visible": {
            outline: `${CONTROLS.plans.insert}px solid`,
            outlineColor: "primary.main",
          },
          ...(l.off && { opacity: CONTROLS.dimmedOpacity }),
          ...REVEALS_ON_ROW,
          ...REVEALS_RULE_NOTE,
        }}
      >
        <RuleNote
          note={l.note ?? ""}
          noteAria={t("plan.line.noteAria")}
          onNote={(text) => set(withNote(l, text))}
          inputRef={noteRef}
        />
        <Box sx={{ ...cell, gap: CONTROLS.gap.wrap }}>
          <DragGrip
            id={`line:${l.id}`}
            data={{ kind: "line", id: l.id, skillPriorityId, label: menuTitle } satisfies DragData}
            label={t("plan.line.drag")}
          />
          <Keyword>{l.t === "when" ? t("plan.if") : t("plan.line.in")}</Keyword>
        </Box>
        {l.t === "when"
          ? rail(l.cond, (g) => set({ ...l, cond: g }))
          : rail(l.phase, (g) => set({ ...l, phase: g }))}
        <Stack direction="row" sx={{ ...cell, flex: "none" }}>
          {ctx.trace && truth !== undefined && (
            <TruthDot value={truth} quiet label={t(verdictKey(truth))} />
          )}
          <OffSwitch
            off={l.off === true}
            onLabel={t("plan.line.switchOn")}
            offLabel={t("plan.line.switchOff")}
            detail={t("cond.switchOffDetail")}
            onSwitch={switchLine}
          />
          <RowBin row label={t("plan.line.delete")} onClick={remove} />
          <RowMore onOpen={setMenu} />
        </Stack>
        {l.t === "in" && (
          <>
            <Box sx={cell}>
              <Keyword>{t("plan.if")}</Keyword>
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <GroupChips
                group={l.only}
                onChange={(g) => set({ ...l, only: g })}
                ctx={ctx.cond}
                emptyMark={{
                  label: t("plan.line.never"),
                  tip: t("plan.line.neverTip"),
                }}
              />
            </Box>
          </>
        )}
      </Box>
      <RowMenu
        at={menu}
        onClose={() => setMenu(null)}
        heading={menuTitle}
        add={[
          <MenuRow
            key="note"
            icon={<MenuIcon of="editNote" />}
            label={t(l.note ? "plan.line.editNote" : "plan.line.addNote")}
            onClick={focusNote}
          />,
        ]}
        change={
          l.t === "when"
            ? [
                <MenuRow
                  key="wrap"
                  icon={<MenuIcon of="wrapInIf" />}
                  label={t("plan.line.wrap")}
                  // Only a skill priority whose one line is this IF wraps (`wrapsInIf`).
                  detail={t(
                    wrap.able ? "plan.line.wrapLineDetail" : "plan.line.wrapOff",
                    keywordSlots(t),
                  )}
                  disabled={!wrap.able}
                  onClick={pick(wrap.run)}
                />,
                ...nameWholeRow(t, ctx.cond, l.cond, lock, pick),
              ]
            : nameWholeRow(t, ctx.cond, l.only, lock, pick)
        }
        arrange={[
          ...moveRows(t, {
            first: i === 0,
            last: i === lines.length - 1,
            keys: true,
            move: (by) => pick(() => move(by))(),
          }),
        ]}
        clip={{
          cut,
          copy,
          paste:
            clipKind === "line"
              ? { above: pasteAt(i), below: pasteAt(i + 1) }
              : { why: t("plan.line.pasteNoLine", keywordSlots(t)) },
          duplicate,
        }}
        onOff={{
          off: l.off === true,
          label: t(l.off ? "plan.line.switchOn" : "plan.line.switchOff"),
          run: () => switchLine(false),
          all: () => switchLine(true),
        }}
        del={{ label: t("plan.line.delete"), run: remove }}
      />
    </>
  );
}

/** "Name this condition…": a whole condition (an IF's, a line's, a target's)
 *  becomes a named condition, and its place holds the one line that stands
 *  for it (`nameGroup`). Then "Save as template…", which keeps a copy for
 *  any team. Each is left out where the board does neither. */
function nameWholeRow(
  t: TranslateFn,
  cond: CondCtx,
  group: CondGroup,
  lock: string | null | undefined,
  pick: (f: () => void) => () => void,
): ReactNode[] {
  const onName = cond.named?.onName;
  const onTemplate = cond.named?.onTemplate;
  return [
    onName && (
      <MenuRow
        key="nameWhole"
        icon={<MenuIcon of="nameCondition" />}
        label={t("named.nameWhole")}
        detail={lock ?? t("named.nameGroupDetail")}
        disabled={lock != null}
        onClick={pick(() => onName(group.id))}
      />
    ),
    // An empty condition keeps nothing worth a name.
    onTemplate &&
      group.terms.length > 0 &&
      saveTemplateRow(
        t,
        "templateWhole",
        pick(() => onTemplate(group)),
      ),
  ].filter(Boolean);
}

/** A skill's name in the kit — or, where the kit does not hold it, the skill
 *  as the plan named it (`lostSkillLabel`). */
function skillLabel(t: TranslateFn, kit: PlanSkill[], skillTypeId: number): string {
  const i = planSkillIndex(kit, skillTypeId);
  return i >= 0 ? kitSkillName(kit, i) : lostSkillLabel(t, skillTypeId);
}

/** A planned skill no kit here holds: its slot per the slot map, with its
 *  corpus name once known — else that name, else the catalog's phrase. Never
 *  its id. */
function lostSkillLabel(t: TranslateFn, skillTypeId: number, name: string | null = null): string {
  const slot = SKILL_SLOTS[String(skillTypeId)]?.[2];
  if (!slot) return name ?? t("plan.cast.unknownSkill");
  return slotNamed(t("plan.skillSlot", { n: slot }), name);
}

/** One cell of an IF block — the condition, THEN, OTHERWISE. Unframed: the
 *  head is fixed so the keywords share a line. */
const IF_CELL = { minWidth: 0 } as const;
const IF_CELL_HEAD = {
  alignItems: "center",
  gap: CONTROLS.gap.wrap,
  height: CONTROLS.plans.nodeRow,
} as const;

function Lane({
  branch,
  node,
  path,
  onChange,
  ctx,
  onRemove,
  entered,
  tail,
}: {
  branch: "then" | "else";
  node: PlanNode & { kind: "if" };
  path: NodePath;
  onChange: (n: PlanNode[]) => void;
  ctx: TreeCtx;
  /** Takes the lane away — an ELSE opened and still empty. Absent = no bin. */
  onRemove?: () => void;
  /** The fall went this way: the IF's condition chose this lane. */
  entered: boolean;
  /** Right-aligned in the lane's head. */
  tail?: ReactNode;
}) {
  const t = useT();
  const lanePath: NodePath = [...path, { parentId: node.id, branch }];
  // No bar of its own: its skill priorities' spine runs down its left edge.
  return (
    <Box sx={{ ...IF_CELL, flex: "1 1 auto", ml: CONTROLS.pad.tight }}>
      <Stack direction="row" sx={{ ...IF_CELL_HEAD, ...REVEALS_ON_ROW }}>
        <Keyword tone={branch}>
          {branch === "then" ? t("plan.lane.then") : t("plan.lane.otherwise")}
        </Keyword>
        {onRemove && <RowBin label={t("plan.lane.removeElse")} onClick={onRemove} />}
        {tail && <Box sx={{ ml: "auto" }}>{tail}</Box>}
      </Stack>
      <Tree path={lanePath} onChange={onChange} entered={entered} {...ctx} />
    </Box>
  );
}

// --------------------------------- cast chips --------------------------------

/** A skill's hover, the rail's tile and a skill priority's chip alike: whose and
 *  which, its form, its side, the game's own text, then `tail` — what the
 *  surface adds (the rail's how-to, a skill priority's live cooldown). */
function skillTip(
  t: TranslateFn,
  name: string,
  kit: PlanSkill[],
  index: number,
  description: string | null | undefined,
  tail: string | null,
): ReactNode {
  const s = kit[index];
  return (
    <Stack>
      <Typography variant="heading">
        {nameMarks(
          t("plan.skill.heading", {
            name: markName(name),
            skill: markName(kitSkillName(kit, index)),
          }),
        )}
      </Typography>
      {formKeyOf(kit, index) && <Typography variant="hint">{t(formKeyOf(kit, index)!)}</Typography>}
      <Typography variant="hint">{t(sideKey(s?.side))}</Typography>
      {s && skillText(description, s.type_id)}
      {tail && <Typography variant="hint">{tail}</Typography>}
    </Stack>
  );
}

/** The game's own text of a skill, as every skill hover shows it; nothing
 *  while it has none (or only the game's placeholder). A reading measure:
 *  a `HoverCard` lifts the tooltip cap, and prose has to state its own. */
function skillText(description: string | null | undefined, skillTypeId: number): ReactNode {
  const text = skillDescription(description, skillTypeId);
  return text ? (
    <Typography variant="note" sx={{ whiteSpace: "pre-line", maxWidth: CONTROLS.tipMaxW }}>
      {gameRichText(text)}
    </Typography>
  ) : null;
}

/** A skill priority's live cooldown line — only when the previewed actor IS the owner:
 *  another champion's turn says nothing about this skill. */
function cooldownLine(t: TranslateFn, s: PlanSkill, champ: ChampRef, ctx: TreeCtx): string | null {
  const live =
    ctx.input && sameChamp(ctx.input.unit.type_id, champ.type_id)
      ? liveSkill(ctx.input, s.type_id).skill
      : undefined;
  if (!live) return null;
  // "blocked" is part of the sentence, not a tail spliced onto it.
  return live.cooldown > 0
    ? t(live.disabled ? "plan.skill.cooldownBlocked" : "plan.skill.cooldown", {
        n: live.cooldown,
      })
    : t(live.disabled ? "plan.skill.readyThisTurnBlocked" : "plan.skill.readyThisTurn");
}

function castTip(t: TranslateFn, node: PlanNode & { kind: "cast" }, trace: EvalTrace): ReactNode {
  const kit = kitOf(node.champ.type_id);
  const hit = trace.targets.get(node.id);
  return (
    <Stack>
      <Typography variant="heading">
        {nameMarks(
          t("plan.cast.tipHeading", {
            who: markName(champPickLabel(t, node.champ.name, node.champ.nth)),
            skill: markName(skillLabel(t, kit, node.skill)),
          }),
        )}
      </Typography>
      {hit ? (
        <Typography variant="hint">
          {nameMarks(
            t("plan.cast.tipTarget", {
              target: targetLabel(t, node.target, true),
              resolved: hit.unit
                ? markName(fullName(hit.unit))
                : hit.ok
                  ? t("plan.cast.tipGameTargetMid")
                  : t("plan.cast.tipNobodyMid"),
              why: reasonText(t, hit.why),
            }),
          )}
        </Typography>
      ) : null}
    </Stack>
  );
}

/** A skipped skill priority's hover under its one-line reason: a CAST skill priority's who and
 *  skill, and — when one of its own lines held it back — that line's
 *  condition with its values, as an IF row's dot shows its own. */
function skipTip(
  t: TranslateFn,
  node: PlanNode,
  trace: EvalTrace,
  named: readonly NamedCond[],
): ReactNode {
  const why = trace.blocked.get(node.id);
  const line =
    why?.r === "line" && isLineSkillPriority(node)
      ? node.lines?.find((l) => l.id === why.line)
      : undefined;
  const group = line && why?.r === "line" && lineGroups(line).find((g) => g.id === why.group);
  const cast = node.kind === "cast" ? castTip(t, node, trace) : null;
  if (!group) return cast ?? undefined;
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      {cast}
      {groupTip(t, group, trace, named)}
    </Stack>
  );
}

type TargetChipProps = {
  target: TargetPolicy;
  /** The skill's legal side; undefined = unknown (A1) — nothing disabled. */
  skillSide: TargetSide | undefined;
  /** The skill refuses its own caster — `self` is illegal even on an ally
   *  skill, and it is the one option the side alone does not rule out. */
  excludesSelf?: boolean;
  nodeId: string;
  onChange: (t: TargetPolicy) => void;
  ctx: TreeCtx;
};

const TargetChip = droppable<TargetChipProps>(
  ({ nodeId, skillSide, ctx }) => ({
    id: `chip:target:${nodeId}`,
    data: {
      zone: "chip",
      accept: "target",
      id: nodeId,
      side: skillSide ?? null,
    } satisfies DropData,
    // A unit, a target tile or a condition: each has a meaning here. Open
    // for every drag, the chip caught what was dropped ON the skill priority (the
    // rail's IF or IN tile) and threw it away.
    disabled: !carriesUnit(ctx.dragging) && !aimsAt(ctx.dragging),
  }),
  TargetChipBody,
);

function TargetChipBody({
  target,
  skillSide,
  excludesSelf,
  nodeId,
  onChange,
  ctx,
  dropRef,
  dropOver,
}: TargetChipProps & DropProps) {
  const t = useT();
  const { trace } = ctx;
  const side = skillSide;
  const unitDrag = carriesUnit(ctx.dragging);
  const { enemy: enemyOk, ally: allyOk, dead: deadOk } = sideAllows(side ?? null);
  const why =
    side === "ally"
      ? t("plan.target.whyAlly")
      : side === "deadAlly"
        ? t("plan.target.whyDeadAlly")
        : side === "anyAlly"
          ? t("plan.target.whyAnyAlly")
          : side === "selfcast"
            ? t("plan.target.whySelfcast")
            : side === "enemy"
              ? t("plan.target.whyEnemy")
              : undefined;
  const opt = (
    key: string,
    label: string,
    ok: boolean,
    group: string,
    detail?: string,
  ): Choice => ({ key, label, group, detail, disabled: ok ? undefined : why });
  const gAny = t("plan.target.groupAny");
  const gEnemies = t("plan.target.groupEnemies");
  const gAllies = t("plan.target.groupAllies");
  const gFallen = t("plan.target.groupFallen");
  // A unit of a side carries the side in its key ("where:ally"), and one
  // that must fit an IF says so ("whereIf:ally").
  const options: Choice[] = [
    opt("gameDefault", t("plan.target.gameDefault"), true, gAny),
    opt(
      "where:enemy",
      t("plan.target.enemyOption"),
      enemyOk,
      gEnemies,
      t("plan.target.sideDetail"),
    ),
    opt(
      "whereIf:enemy",
      t("plan.target.enemyWhereOption"),
      enemyOk,
      gEnemies,
      t("plan.target.enemyWhereDetail"),
    ),
    opt(
      "killable",
      t("plan.target.killable"),
      enemyOk,
      gEnemies,
      t(
        placeIsPvp(ctx.cond.cast?.place ?? null) && !providers.planReader.estimates(true)
          ? "plan.target.killableInPvp"
          : "plan.target.killableDetail",
      ),
    ),
    opt("champ", t("plan.target.namedChampion"), enemyOk, gEnemies),
    {
      key: "self",
      label: t("plan.target.self"),
      group: gAllies,
      // Disabled for two different reasons, and the shared `why` only knows
      // about the side — a self-excluded ally skill needs its own sentence.
      disabled: excludesSelf
        ? t("plan.target.whyExcludesSelf")
        : targetFitsSide({ t: "self" }, side ?? null)
          ? undefined
          : why,
    },
    opt("where:ally", t("plan.target.allyOption"), allyOk, gAllies, t("plan.target.sideDetail")),
    opt(
      "whereIf:ally",
      t("plan.target.allyWhereOption"),
      allyOk,
      gAllies,
      t("plan.target.allyWhereDetail"),
    ),
    opt("allyChamp", t("plan.target.namedAlly"), allyOk, gAllies),
    // A revive aims at a corpse, which every other ally option filters out.
    // The cast is blocked when nobody is down, so "revive" needs no guarding
    // condition of its own.
    opt(
      "deadAlly:firstFallen",
      t("plan.target.firstFallen"),
      deadOk,
      gFallen,
      t("plan.target.firstFallenDetail"),
    ),
    opt(
      "deadAlly:highestMaxHp",
      t("plan.target.strongestFallen"),
      deadOk,
      gFallen,
      t("plan.target.strongestFallenDetail"),
    ),
    opt("deadChamp", t("plan.target.namedFallen"), deadOk, gFallen),
  ];
  const currentKey =
    target.t === "where"
      ? `${target.cond ? "whereIf" : "where"}:${target.side}`
      : target.t === "deadAlly"
        ? `deadAlly:${target.pick}`
        : target.t;
  const illegal = !targetFitsSide(target, side ?? null, excludesSelf === true);
  const hit = trace?.targets.get(nodeId);
  /** The target when it NAMES champions first to last — enemies, or allies
   *  living or fallen. One binding so the chips below narrow once. */
  const named =
    target.t === "champ" || target.t === "allyChamp" || target.t === "deadChamp" ? target : null;
  const tip = (
    <Stack>
      {illegal ? (
        <>
          <Typography variant="heading" sx={{ color: "error.main" }}>
            {t("plan.target.illegal")}
          </Typography>
          <Typography variant="hint">{t("plan.target.illegalWhy", { why: why ?? "" })}</Typography>
        </>
      ) : hit ? (
        <>
          <Typography variant="heading">
            {hit.unit
              ? fullName(hit.unit)
              : hit.ok
                ? t("plan.target.gameOwn")
                : t("plan.target.noTarget")}
          </Typography>
          <Typography variant="hint">
            {nameMarks(
              t("plan.target.labelWhy", {
                target: targetLabel(t, target, true),
                why: reasonText(t, hit.why),
              }),
            )}
          </Typography>
        </>
      ) : (
        <Typography variant="hint">
          {nameMarks(
            why
              ? t("plan.target.labelWhy", { target: targetLabel(t, target, true), why })
              : targetLabel(t, target, true),
          )}
        </Typography>
      )}
      {unitDrag && <Typography variant="hint">{t("plan.target.dropHere")}</Typography>}
    </Stack>
  );
  return (
    <>
      <ChoiceChip
        ariaLabel={t("plan.target.aria")}
        label={targetLabel(t, target)}
        options={options}
        value={currentKey}
        onPick={(k) => {
          const [key, arg] = k.split(":") as [TargetPolicy["t"], string | undefined];
          if (key === "champ")
            onChange({ t: "champ", order: target.t === "champ" ? target.order : [] });
          else if (key === "allyChamp" || key === "deadChamp")
            // Keeps the teammates already named, so switching between "named
            // ally" and "named fallen" does not clear the list. An enemy is
            // nobody on the team, so that list starts empty.
            onChange({
              t: key,
              order: target.t === "allyChamp" || target.t === "deadChamp" ? target.order : [],
            });
          else if (key === "deadAlly")
            onChange({
              t: "deadAlly",
              pick: arg === "highestMaxHp" ? "highestMaxHp" : "firstFallen",
            });
          else if (k.startsWith("where")) {
            const side = arg === "ally" ? "ally" : "enemy";
            // A side switch keeps how it picks; asking for an IF adds an
            // empty one (everyone fits until a line says otherwise), and
            // leaving it drops the IF.
            const by = target.t === "where" ? target.by : undefined;
            const cond = k.startsWith("whereIf") ? (targetCond(target) ?? groupOf()) : undefined;
            onChange({ t: "where", side, ...(cond && { cond }), ...(by && { by }) });
          } else onChange({ t: key } as TargetPolicy);
        }}
        tip={tip}
        tone={illegal ? "bad" : unitDrag ? (dropOver ? "hot" : "plain") : "plain"}
        dropRef={dropRef}
      />
      {target.t === "where" && <RankChips target={target} onChange={onChange} ctx={ctx} />}
      {/* Named champions — enemies (`champ`), living allies (`allyChamp`)
          or fallen ones (`deadChamp`): a list, the first of it the cast can
          land on taking it. */}
      {named && (
        <OrderChips
          side={named.t === "champ" ? "enemy" : "ally"}
          order={named.order}
          required
          onChange={(order) => onChange({ ...named, order })}
          ctx={ctx}
        />
      )}
    </>
  );
}

/** A named target's champions, as the board's chips name them: the team
 *  being edited and the shown board (`ChampOrderChips`). */
function OrderChips({
  ctx,
  ...rest
}: {
  side: "ally" | "enemy";
  required?: boolean;
  order: ChampRef[];
  onChange: (order: ChampRef[]) => void;
  ctx: TreeCtx;
}) {
  return <ChampOrderChips {...rest} cast={ctx.cond.cast} input={ctx.input} />;
}

type WhereTarget = Extract<TargetPolicy, { t: "where" }>;

/** WHICH ONE of the units that fit: the lowest or the highest of a reading
 *  (its own chips: the reading and what it needs), or champions named first
 *  to last (`OrderChips`). */
function RankChips({
  target,
  onChange,
  ctx,
}: {
  target: WhereTarget;
  onChange: (t: TargetPolicy) => void;
  ctx: TreeCtx;
}) {
  const t = useT();
  const by = target.by;
  const order = by && "order" in by ? by.order : null;
  const reading = by && "metric" in by ? by : null;
  const metric = reading?.metric ?? LOWEST_HP.metric;
  const setOrder = (next: ChampRef[]) => onChange({ ...target, by: { order: next } });
  // Lowest HP % is the default, so it is stored as no ranking at all.
  const setReading = (dir: "lowest" | "highest", m: MetricRef) => {
    const { by: _was, ...rest } = target;
    onChange(dir === "lowest" && m.m === "hpPct" ? rest : { ...rest, by: { dir, metric: m } });
  };
  return (
    <>
      <ChoiceChip
        ariaLabel={t("plan.target.byAria")}
        label={order ? t("plan.target.byOrderLabel") : rankDirWord(t, reading?.dir ?? "lowest")}
        options={[
          ...rankDirChoices(t),
          {
            key: "order",
            label: t("plan.target.byOrder"),
            detail: t("plan.target.byOrderDetail"),
          },
        ]}
        value={order ? "order" : (reading?.dir ?? "lowest")}
        onPick={(k) =>
          k === "order" ? setOrder(order ?? []) : setReading(k as "lowest" | "highest", metric)
        }
        tip={t("plan.target.byTip", { by: rankLabel(t, by) })}
      />
      {!order && (
        <UnitMetricChips
          ariaLabel={t("plan.target.byMetricAria")}
          metric={metric}
          onChange={(m) => setReading(reading?.dir ?? "lowest", m)}
          ctx={ctx.cond}
        />
      )}
      {order && <OrderChips side={target.side} order={order} onChange={setOrder} ctx={ctx} />}
    </>
  );
}

/** A `where` target's IF, under its skill priority's row: the units it can land on
 *  are the ones it holds for — "target" in it is each of them in turn. Its
 *  dot reads the unit the target landed on. Changing the target away from
 *  "that fits" takes it away; it has no switch or bin of its own. */
function TargetLine({
  target,
  cond,
  onChange,
  ctx,
}: {
  target: WhereTarget;
  cond: CondGroup;
  onChange: (t: TargetPolicy) => void;
  ctx: TreeCtx;
}) {
  const t = useT();
  const truth = ctx.trace?.truth.get(cond.id);
  const cell = {
    display: "flex",
    alignItems: "center",
    gap: CONTROLS.gap.wrap,
    height: CONTROLS.plans.condRail.term,
  };
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "auto minmax(0, 1fr) auto",
        alignItems: "start",
        gap: CONTROLS.gap.toolbar,
        minWidth: 0,
        px: CONTROLS.pad.box,
        py: CONTROLS.pad.tight,
      }}
    >
      <Explainer tip={t("plan.target.whereLine", keywordSlots(t))}>
        <Box sx={cell}>
          <FilterCenterFocusRounded
            sx={{ fontSize: CONTROLS.plans.condRail.glyph, color: "text.secondary" }}
          />
          <Keyword>{t("plan.if")}</Keyword>
        </Box>
      </Explainer>
      <Box sx={{ minWidth: 0 }}>
        <GroupChips
          group={cond}
          onChange={(next) => onChange({ ...target, cond: next })}
          ctx={{ ...ctx.cond, weighs: true }}
          // With no line on, nobody is ruled out.
          emptyMark={{ label: t("plan.target.everyone"), tip: t("plan.target.everyoneTip") }}
        />
      </Box>
      <Box sx={cell}>
        {ctx.trace && truth !== undefined && (
          <TruthDot value={truth} quiet label={t(verdictKey(truth))} />
        )}
      </Box>
    </Box>
  );
}
