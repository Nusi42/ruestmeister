// Rüstmeister UI design-system primitives.
//
// Every screen composes these; they read the MUI theme and add no colours or
// spacing of their own beyond theme tokens. To restyle the app, change the
// theme — not these, and not the call sites. No hardcoded colours here.

import { markName, plainName, NAME_OPEN, NAME_CLOSE } from "./nameMark";
import { numberLocale, timeLocale } from "./i18n/locale";
import { RESOURCE_ICONS, resourcesOfSprite } from "./resourceIcons";
import DragIndicatorRounded from "@mui/icons-material/DragIndicatorRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import LockOpenRounded from "@mui/icons-material/LockOpenRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import { ONE_ENTRY_MENU } from "./oneEntryMenu";
import {
  Children,
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ComponentPropsWithRef,
  type ChangeEvent as ReactChangeEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { HexColorPicker } from "react-colorful";
import TuneRounded from "@mui/icons-material/TuneRounded";
import Box from "@mui/material/Box";
import { useTheme, type SxProps, type Theme } from "@mui/material/styles";
import Button from "@mui/material/Button";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import ButtonBase from "@mui/material/ButtonBase";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog, { type DialogProps } from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Divider from "@mui/material/Divider";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import MenuList from "@mui/material/MenuList";
import Paper from "@mui/material/Paper";
import Popover from "@mui/material/Popover";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import SvgIcon, { type SvgIconProps } from "@mui/material/SvgIcon";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import MuiTooltip, { type TooltipProps } from "@mui/material/Tooltip";
import { useForkRef } from "@mui/material/utils";
import Typography, { type TypographyProps } from "@mui/material/Typography";
import ChecklistRounded from "@mui/icons-material/ChecklistRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import DeleteSweepRounded from "@mui/icons-material/DeleteSweepRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import CasinoRounded from "@mui/icons-material/CasinoRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import Drawer from "@mui/material/Drawer";
import ConstructionRounded from "@mui/icons-material/ConstructionRounded";
import ContrastRounded from "@mui/icons-material/ContrastRounded";
import DeselectRounded from "@mui/icons-material/DeselectRounded";
import FilterListRounded from "@mui/icons-material/FilterListRounded";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRounded from "@mui/icons-material/KeyboardArrowUpRounded";
import SelectAllRounded from "@mui/icons-material/SelectAllRounded";
import UnfoldLessRounded from "@mui/icons-material/UnfoldLessRounded";
import UnfoldMoreRounded from "@mui/icons-material/UnfoldMoreRounded";
import VisibilityOffRounded from "@mui/icons-material/VisibilityOffRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import RadioButtonCheckedRounded from "@mui/icons-material/RadioButtonCheckedRounded";
import RadioButtonUncheckedRounded from "@mui/icons-material/RadioButtonUncheckedRounded";
// The no-set marker lives in the set-icon folder but is NOT a set: it has no
// id, so the id glob skips it and it imports by name (see `NoSetIcon`).
import {
  closestCenter,
  DndContext,
  DragOverlay,
  pointerWithin,
  useDndContext,
  useDndMonitor,
  useDraggable,
  useDroppable,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  BIN_DROP,
  binAutoScroll,
  bindBinNode,
  binFirst,
  isBin,
  lockedSensors,
  useBoardDnd,
  useLivePointer,
  usePointerSortable,
} from "./dnd";
import NO_SET_ICON from "./assets/no-set.svg?url";
import { shippedArt, shippedArtById } from "./shippedArt";
import { SLOT_ART } from "./slotArt";
import {
  BIN_ICON_CLASS,
  CONTROLS,
  FIND_MARK,
  INK_KEEP,
  INK_ON,
  FIND_MARK_CURRENT,
  FLAG_TILE_CLASS,
  DRAG_HANDLE_CLASS,
  FONTS,
  LOCK_DEAD,
  LOCK_ZONE_ATTR,
  MENU_OPEN_ATTR,
  ROW_MENU_ATTR,
  ROW_MENU_HEADING_ATTR,
  STAT_COLOR_BY_NAME,
  solverAxisColor,
  EFFECT_CATEGORY_COLOR,
  TILE_TOGGLE_CLASS,
  NOWRAP_TOGGLE_CLASS,
  WORD_TILE_CLASS,
  floatingShadow,
  GOLD_LIT,
  GOLD_TITLE,
  LEVEL_MARK,
  TABULAR,
  TOUCH_ATTR,
} from "./theme";
import { windowRange } from "./windowRange";
import { DAY_MS, HOUR_MS, MINUTE_MS, dayStartMs } from "./timeUnits";
import {
  BREATHE_ANIMATION,
  BREATHE_KEYFRAMES,
  DID_IT_MS,
  FLOURISH_MS,
  FLOURISH_SX,
  ORNAMENT_GLINT_ANIMATION,
  ORNAMENT_GLINT_CROSS_S,
  ORNAMENT_GLINT_DASH,
  ORNAMENT_GLINT_KEYFRAMES,
  REDUCED_MOTION,
  lockMarkRef,
  pulseLockMarks,
} from "./motion";
import { suggestName, type NameFlourish, type NameKind } from "./nameGen";
import { localList, useLocalList } from "./storage";
import { STAT_SHORT, fmtNum } from "./stats";
import { gameTextMarks } from "./plans";
import { foldInPlace, useFold, useT, type I18nKey, type TranslateFn } from "./i18n";
import {
  addTag,
  deleteTag,
  isMarkTag,
  type Tag,
  tagCount,
  type Tags,
  type TagSubject,
  updateTag,
  visibleTags,
  withTag,
  allTagged,
  withoutTags,
  type Teams,
  UNGROUPED_GROUP,
  UNNAMED_GROUP,
  STAT_LABELS,
  shownMove,
  pieceName,
  type UiPiece,
  HEX_COLOR,
} from "./optimizer/model";
import { MenuIcon } from "./menuIcons";
import { MEANING_GLYPHS } from "./glyphRegistry";
import { rarityName } from "./relics";
import {
  type BoardSection,
  type LaneTable,
  NARROW_QUERY,
  packLanes,
  useBoxWidth,
  useWindowShape,
  WIDTH,
} from "./responsive";

// ---- control vocabulary ----------------------------
// Interactive ⇒ Button / ToggleButton (30px, theme radius, fixed widths in
// toolbars). Read-only state ⇒ StatusBadge. Counts/annotations ⇒ CountBadge.
// The pill shape (Chip) is retired from app chrome — champCard keeps its own
// engineered internals. Badges are NEVER clickable; anything that appears
// with state renders into a reserved slot so neighbors don't move.
// ALL geometry (heights, radii, dot size, slot widths, gaps) comes from
// CONTROLS in theme.ts — never a bare number at a call site.

export type BadgeColor = "default" | "success" | "warning" | "error" | "primary";

/** A hover's text with each control it names drawn in the app's blue
 *  (docs/wording.md, rule 21). A hover names a control as `“{slot}”`, the
 *  slot filled from the control's OWN catalog label, so the quotes mark it
 *  in plain text (a log, a screen reader) and the plate colours it. Strings
 *  only — rich content marks its own names. */
export function hoverMarks(node: ReactNode): ReactNode {
  if (typeof node !== "string") return node;
  // A name in a hover wears its look too (`markName`).
  if (!node.includes("“")) return nameMarks(node);
  return node.split(/(“[^”]+”)/).map((part, i) =>
    i % 2 ? (
      <Box key={i} component="span" sx={{ color: "primary.main" }}>
        {part}
      </Box>
    ) : (
      <Fragment key={i}>{nameMarks(part)}</Fragment>
    ),
  );
}

const NAME_MARKED = new RegExp(`${NAME_OPEN}([^${NAME_CLOSE}]*)${NAME_CLOSE}`);

/** Re-exported: `nameMark.ts` writes the marks, `nameMarks` below draws them. */
export { markName, plainName };

/** The name look: full contrast and semibold, over a sentence in any role.
 *  `nameMarks` draws a marked name in it, `ChampName` a champion's. */
export const NAME_LOOK = { color: "text.primary", fontWeight: 600 } as const;

/** `text` with each `markName` drawn in the name look (`NAME_LOOK`).
 *  Unmarked text comes back as is. */
export function nameMarks(text: string, look: object = NAME_LOOK): ReactNode {
  if (!text.includes(NAME_OPEN)) return text;
  // ONE span around the whole line: in a flex parent (a Button) loose text
  // and spans become flex items, and the spaces around the name collapse.
  return (
    <span>
      {text.split(NAME_MARKED).map((part, i) =>
        i % 2 ? (
          <Box key={i} component="span" sx={look}>
            {part}
          </Box>
        ) : (
          part
        ),
      )}
    </span>
  );
}

/** The ONE template for tooltip content with structure:
 *  an optional lead line, bullet points with real markers, an
 *  optional dimmed footnote — instead of call sites jamming three thoughts
 *  into one fat paragraph. Copy rule rides along: plain language, game
 *  lingo welcome, mathematical wording rationed. */
export function TipContent(props: { lead?: ReactNode; points?: ReactNode[]; note?: ReactNode }) {
  return (
    <Stack spacing={0.5}>
      {props.lead != null && <Box component="span">{hoverMarks(props.lead)}</Box>}
      {props.points != null && props.points.length > 0 && (
        <Box component="ul" sx={{ m: 0, pl: 2 }}>
          {props.points.map((p, i) => (
            <li key={i}>{hoverMarks(p)}</li>
          ))}
        </Box>
      )}
      {props.note != null && (
        <Box component="span" sx={{ opacity: 0.75 }}>
          {hoverMarks(props.note)}
        </Box>
      )}
    </Stack>
  );
}

/** The ONE way a tooltip lists THINGS — the members of
 *  a set, the steps of a routine, what a number is made of. A run-on
 *  "a, b, c, d, e, f, g" forces the reader to parse prose to count; the same
 *  items as a column are countable at a glance.
 *
 *  Use it inside `TipContent`'s `lead`/`points`, or on its own. `label` names
 *  what is being enumerated ("Everything that isn't base stats or gear"); the
 *  items follow under it. Anything with a gesture belongs in `GestureLegend`
 *  instead. */
export function TipList(props: { label?: ReactNode; items: ReactNode[] }) {
  return (
    <Box component="span" sx={{ display: "block" }}>
      {props.label != null && <Box component="span">{hoverMarks(props.label)}</Box>}
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {props.items.map((it, i) => (
          <li key={i}>{hoverMarks(it)}</li>
        ))}
      </Box>
    </Box>
  );
}

/** The ONE way a tooltip spells out what the mouse does:
 *  a rule separating it from the content above, then one aligned
 *  row per gesture — gesture in the dimmed voice, effect in the plain one,
 *  columns lining up. Bullet-and-em-dash prose was the wrong register for a
 *  key legend, and glued to a set description it read as part of it. */
export function GestureLegend({
  gestures,
  standalone,
}: {
  gestures: [ReactNode, ReactNode][];
  /** The legend IS the whole tooltip — no content above it to be separated
   *  from, so the rule and its lead-in space would just float. */
  standalone?: boolean;
}) {
  return (
    <Box
      component="span"
      sx={{
        display: "block",
        ...(standalone
          ? {}
          : {
              mt: CONTROLS.gap.wrap,
              pt: CONTROLS.gap.wrap,
              borderTop: 1,
              borderColor: "divider",
            }),
      }}
    >
      {gestures.map(([gesture, effect], i) => (
        <Box key={i} component="span" sx={{ display: "flex", gap: CONTROLS.gap.wrap }}>
          <Box
            component="span"
            sx={{
              width: CONTROLS.gestureLegend.gestureW,
              flex: "0 0 auto",
              color: "text.secondary",
            }}
          >
            {gesture}
          </Box>
          <Box component="span" sx={TRUNCATES}>
            {effect}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/** The CONTENT of the one hover plate — a name over an
 *  optional detail block, left-aligned in a capped column.
 *
 *  Left, not centered: the detail is often MULTI-LINE (a relic's stat
 *  lines, a set's description and proc note), and centered ragged-both-
 *  edges prose is the harder read. It was centered while the plates were
 *  one-word names, and the rich hovers inherited it.
 *  One alignment everywhere is the point — a short name
 *  reads the same left as centered, a stat block does not.
 *
 *  Exported because some anchors CANNOT use `IconLabel` itself: the board
 *  card's badge and portrait must anchor a bare positioned Box (a wrapper
 *  span would move the board/video layout), and a set tile anchors a
 *  ToggleButton. Those render their own `Tooltip` around THIS plate — never
 *  a copy of it, which is how the alignment drifted apart before. */
export function IconLabelPlate(props: { label: ReactNode; detail?: ReactNode }) {
  return (
    // `minWidth: 0` + `maxWidth: 100%`: the plate's own cap (theme MuiTooltip
    // `tipMaxW`) only bites if the content can shrink to it. `alignItems:
    // flex-start` sizes the children to their INTRINSIC width, and a nested
    // flex row inside a detail (a relic line's icon + name) then sits at
    // `min-width: auto` — so a long name pushed the row past the cap and
    // overflowed the plate rather than wrapping inside it.
    <InPlateContext value={true}>
      <Stack sx={{ alignItems: "flex-start", textAlign: "left", minWidth: 0 }}>
        {/* The name in the app's ordinary voice: the
            gold small caps read as a group heading, and a hover holding
            only a name had nothing under it to head. */}
        <Typography variant="label" sx={{ lineHeight: CONTROLS.tipTitleLH }}>
          {hoverMarks(props.label)}
        </Typography>
        {props.detail != null && (
          <Typography variant="hint" component="div" sx={{ minWidth: 0, maxWidth: "100%" }}>
            {hoverMarks(props.detail)}
          </Typography>
        )}
      </Stack>
    </InPlateContext>
  );
}

/** The ONE body of a game thing's hover (a relic, gemstone, blessing, skill),
 *  under its name: what it is, its numbers, then the game's own words a
 *  little apart, then `children` (its levels). `art`: its picture, beside the
 *  facts (the text without any); the name above says it, so a reader skips it. */
export function ItemDetail(props: {
  art?: ReactNode;
  facts?: ReactNode;
  stats?: ReactNode;
  /** The game's own words, as `gameRichText` renders them. */
  text?: ReactNode;
  children?: ReactNode;
}) {
  const led = !!props.facts || !!props.stats;
  const head = (
    <>
      {props.facts && <div>{props.facts}</div>}
      {props.stats && <div>{props.stats}</div>}
    </>
  );
  const text = props.text && <Box sx={{ mt: led ? CONTROLS.gap.wrap : 0 }}>{props.text}</Box>;
  return (
    <>
      {props.art ? (
        <Stack direction="row" spacing={CONTROLS.gap.toolbar}>
          <Box aria-hidden data-item-art sx={{ flexShrink: 0, lineHeight: 0 }}>
            {props.art}
          </Box>
          <Box sx={{ minWidth: 0 }}>{led ? head : text}</Box>
        </Stack>
      ) : (
        head
      )}
      {(led || !props.art) && text}
      {props.children}
    </>
  );
}

/** Two columns of prose in a hover (`IconLabel wide="own"`), one under the
 *  other where the window is narrow. */
export function PlateColumns({ children }: { children: ReactNode }) {
  const plate = CONTROLS.relicPlate;
  return (
    <Box
      sx={{
        display: "grid",
        width: `min(${plate.w}px, calc(100vw - ${plate.winGap}px))`,
        gridTemplateColumns: `repeat(auto-fit, minmax(${plate.col}px, 1fr))`,
        columnGap: CONTROLS.gap.section,
        rowGap: CONTROLS.gap.toolbar,
      }}
    >
      {children}
    </Box>
  );
}

/** What each level of a thing adds, in the game's words: the levels a line
 *  reads at, then its text. `current` = the level she has: the highest line
 *  it reaches is in play, the ones above are ahead; null = none known. */
export function LevelTable(props: {
  head: string;
  rows: readonly { from: number; to?: number; text: string }[];
  current: number | null | undefined;
}) {
  const { rows, current } = props;
  if (rows.length === 0) return null;
  const inPlay =
    current == null ? null : Math.max(0, ...rows.map((r) => r.from).filter((n) => n <= current));
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content minmax(0, 1fr)",
        columnGap: CONTROLS.gap.toolbar,
        mt: CONTROLS.gap.toolbar,
      }}
    >
      <Typography variant="label" sx={{ gridColumn: "1 / -1" }}>
        {props.head}
      </Typography>
      {rows.map((r) => {
        const mark =
          inPlay == null || r.from < inPlay
            ? undefined
            : r.from === inPlay
              ? LEVEL_MARK.current
              : LEVEL_MARK.ahead;
        return (
          <Fragment key={r.from}>
            <Box sx={{ ...TABULAR, ...mark }}>
              {r.to == null || r.to === r.from ? r.from : `${r.from}–${r.to}`}
            </Box>
            <Box sx={mark}>{formatGameRichText(r.text)}</Box>
          </Fragment>
        );
      })}
    </Box>
  );
}

/** Set inside every hover plate (`IconLabelPlate`, `Explainer`'s tip,
 *  `HoverCard`'s paper).
 *  Text drawn INSIDE a plate WRAPS rather than cutting:
 *  a plate is where a cut line is unrolled, so a second plate
 *  inside it is the one thing it must never hold. A component drawn both in
 *  a row and in a plate (`ChampIdentityRow`) asks this to choose, and
 *  `MeasuredHover` never arms in here. */
const InPlateContext = createContext(false);

/** Is this drawn inside a hover plate? See `InPlateContext`. */
export function useInPlate(): boolean {
  return use(InPlateContext);
}

/** Where the pointer last was, for `Tooltip`'s guard: a scroll carries no
 *  position of its own. */
const pointerAt = { x: -1, y: -1 };
// A unit test's window stub has no listeners: only a real window is watched.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener(
    "pointermove",
    (e) => {
      pointerAt.x = e.clientX;
      pointerAt.y = e.clientY;
    },
    { capture: true, passive: true },
  );
  // A finger moves nothing between taps: where it lands is where it is.
  window.addEventListener(
    "pointerdown",
    (e) => {
      pointerAt.x = e.clientX;
      pointerAt.y = e.clientY;
    },
    { capture: true, passive: true },
  );
}

/** What a tap on a hover's anchor does instead of opening its plate: the
 *  anchor's own press (a button, a tab, a field). */
const TAP_PRESS =
  'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="combobox"], [role="option"], label';

/** Every hover in the app is this `Tooltip`: MUI's, plus a guard that shuts
 *  it once the pointer is no longer over its anchor (hovers that stayed up
 *  for good). MUI closes a plate only on
 *  its anchor's `mouseleave`, and that never comes when
 *  - the wheel scrolls the anchor away from a pointer that does not move
 *    (the browser re-hovers after a scroll but sends no leave event);
 *  - a menu or dialog opens over the anchor — React counts a portal opened
 *    from inside the anchor as part of it, so moving onto it is no leave.
 *  So while a plate is open, every pointer move, scroll and click asks the
 *  page what is under the pointer, and closes the plate when that is not
 *  inside the anchor. The plate itself never answers: it takes no pointer
 *  (`disableInteractive`, theme). */
function Tooltip({ open: openProp, onOpen, onClose, children, ...rest }: TooltipProps) {
  const [selfOpen, setSelfOpen] = useState(false);
  const open = openProp ?? selfOpen;
  const anchorRef = useRef<Element | null>(null);
  const ref = useForkRef((children as ReactElement<{ ref?: Ref<Element> }>).props.ref, anchorRef);
  const shut = useEffectEvent((e: Event) => {
    setSelfOpen(false);
    onClose?.(e);
  });
  // THE TAP PATH: in the phone class there is
  // no hover, so a tap on the anchor opens the same plate and a tap anywhere
  // else shuts it (the guard below). An anchor that has a press of its own
  // keeps it: a long press shows its plate (MUI's touch hold).
  const tap = useEffectEvent((e: MouseEvent) => {
    if (!document.documentElement.hasAttribute(TOUCH_ATTR)) return;
    const anchor = anchorRef.current;
    const press = (e.target as Element | null)?.closest(TAP_PRESS);
    if (!anchor || (press && anchor.contains(press)) || anchor.matches(TAP_PRESS)) return;
    if (open) shut(e);
    else {
      setSelfOpen(true);
      onOpen?.(e as unknown as React.SyntheticEvent);
    }
  });
  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const on = (e: Event) => tap(e as MouseEvent);
    anchor.addEventListener("click", on);
    return () => anchor.removeEventListener("click", on);
    // Every render: the anchor's node may be a new one.
  });
  // A layout effect: listening from the commit that shows the plate. A
  // passive effect runs after the paint, so a single scroll landing between
  // the two was missed and the plate stayed up.
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    const check = (e: Event) => {
      const anchor = anchorRef.current;
      const under = document.elementFromPoint(pointerAt.x, pointerAt.y);
      if (anchor?.isConnected && under && anchor.contains(under)) return;
      shut(e);
    };
    // A scroll or click changes the page a frame later (the new rows, the
    // menu that opens) — look then, not now.
    const later = (e: Event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => check(e));
    };
    const opts = { capture: true, passive: true } as const;
    window.addEventListener("pointermove", check, opts);
    window.addEventListener("scroll", later, opts);
    window.addEventListener("click", later, opts);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", check, opts);
      window.removeEventListener("scroll", later, opts);
      window.removeEventListener("click", later, opts);
    };
  }, [open]);
  const title = hoverMarks(rest.title);
  return (
    <MuiTooltip
      // The phone class: a hold opens a pressable anchor's plate, and a plate
      // stays until the next tap elsewhere.
      {...{ enterTouchDelay: CONTROLS.layout.holdMs, leaveTouchDelay: 600_000 }}
      {...rest}
      // Every hover draws its marks: a name (`markName`), a control's name.
      {...{ title }}
      open={open}
      onOpen={(e) => {
        setSelfOpen(true);
        onOpen?.(e);
      }}
      onClose={(e) => {
        setSelfOpen(false);
        onClose?.(e);
      }}
    >
      {/* The guard needs the anchor's node, and the child is the anchor;
          its own ref is kept (forked), MUI forks this one with its own. */}
      {/* eslint-disable-next-line @eslint-react/no-clone-element -- see above */}
      {cloneElement(
        children as ReactElement<{
          ref?: Ref<Element>;
          "data-tap-hover"?: string;
          "aria-label"?: string;
        }>,
        {
          ref,
          "data-tap-hover": "",
          // MUI names the anchor by a STRING title only; drawing its marks
          // made it a node, so the name is kept here, marks stripped.
          ...(title !== rest.title &&
            typeof rest.title === "string" &&
            !rest.describeChild &&
            (children as ReactElement<{ "aria-label"?: string }>).props["aria-label"] == null && {
              "aria-label": plainName(rest.title),
            }),
        },
      )}
    </MuiTooltip>
  );
}

/** ONE STACK, NEVER TWO PLATES. A plate's anchor
 *  (`IconLabel`) shares its words here; a `HoverCard` opening INSIDE it —
 *  a champion face in a row that has its own plate — puts those words on
 *  its own stack, above its card, and holds the outer plate shut while it
 *  is open. So the row's words and the face's card read as one hover. */
type PlateHost = { words: ReactNode; hold: (held: boolean) => void };
const PlateHostContext = createContext<PlateHost | null>(null);

/** The ONE hover idiom for icon-only surfaces:
 *  layouts carry just the icon; hovering floats the icon's NAME on the
 *  themed plate, an optional detail line under it. Pure overlay — revealing it never moves layout. Wraps
 *  its child in an inline-flex span so any icon can anchor the plate. */
export function IconLabel(props: {
  label: ReactNode;
  detail?: ReactNode;
  placement?: TooltipProps["placement"];
  /** Stretch the anchor span (icon-only buttons that fill their cell). */
  fullWidth?: boolean;
  /** Anchor the plate on the CHILD itself, adding no wrapper span.
   *
   *  For a layout engineered to the pixel — the board/video card, whose
   *  badges and portraits are absolutely positioned inside a fixed box —
   *  where an extra inline-flex span between the anchor and its parent
   *  moves things. The child must then be a single element that forwards
   *  its ref and takes DOM props, which every MUI/`Box` anchor does.
   *
   *  Why an option and not a second component: the plate, the placement
   *  and the voice are identical either way, and the reason those cards
   *  hand-rolled a `Tooltip` for years was that the ONLY thing they needed
   *  to change was the wrapper. */
  bare?: boolean;
  /** A plate that is a TABLE (the move list's per-unit lines) gets the
   *  wide measure (`tipWideW`) instead of the label cap; `own` = the
   *  detail sets its width itself. */
  wide?: boolean | "own";
  /** Put the plate OUTSIDE the left edge of the first element matching this
   *  selector, level with the anchor — for a press inside a narrow rail whose
   *  other rows the plate must not cover. */
  leftOf?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Held shut while a card inside this anchor shows these words itself.
  // COUNTED, not a flag: a row holds several faces, and pointing from one
  // to the face on its left opened the new card before the old one let go
  // — the flag ended false with a card open, and the words showed twice.
  const [holds, setHolds] = useState(0);
  // Letting go also forgets the hover. MUI calls `onClose` only while its
  // `open` prop is true, so a pointer that left while held was never heard,
  // and the plate came back for good once the card shut (a battle row
  // in the Routine page's Today card). A pointer
  // still on the anchor opens it again on its next move.
  const hold = useCallback((on: boolean) => {
    setHolds((n) => n + (on ? 1 : -1));
    if (!on) setOpen(false);
  }, []);
  const held = holds > 0;
  const plate = <IconLabelPlate label={props.label} detail={props.detail} />;
  return (
    <Tooltip
      open={open && !held}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      placement={props.placement ?? "top"}
      title={plate}
      slotProps={{
        ...(props.wide
          ? { tooltip: { sx: { maxWidth: props.wide === "own" ? "none" : CONTROLS.tipWideW } } }
          : {}),
        ...(props.leftOf
          ? {
              popper: {
                modifiers: [
                  {
                    name: "offset",
                    options: {
                      offset: ({ reference }: { reference: { x: number } }) => {
                        const edge = document.querySelector(props.leftOf!)?.getBoundingClientRect();
                        return [0, edge ? Math.max(0, reference.x - edge.left) + 6 : 0];
                      },
                    },
                  },
                ],
              },
            }
          : {}),
      }}
    >
      {props.bare ? (
        (props.children as ReactElement)
      ) : (
        <HoverAnchor fullWidth={props.fullWidth}>
          <PlateHostContext value={{ words: plate, hold }}>{props.children}</PlateHostContext>
        </HoverAnchor>
      )}
    </Tooltip>
  );
}

/** The span a hover hangs on when its child cannot carry it — a disabled
 *  control (it swallows the pointer), plain text, a group. ONE shape for
 *  `IconLabel` and `Explainer`, so moving a hover from one voice to the
 *  other never moves the control. */
function HoverAnchor({
  fullWidth,
  children,
  ...tooltipProps
}: {
  fullWidth?: boolean;
  children: ReactNode;
} & ComponentPropsWithRef<"span">) {
  // `tooltipProps`: MUI's Tooltip hands its child the pointer/focus handlers
  // and the ref it measures — dropping them leaves a plate that never opens.
  return (
    <Box
      component="span"
      {...tooltipProps}
      sx={{
        display: "inline-flex",
        flex: "0 0 auto",
        minWidth: 0,
        ...(fullWidth ? { width: "100%" } : {}),
      }}
    >
      {children}
    </Box>
  );
}

/** A hover card's content never SHRINKS while the card is open.
 *  The popper places the card again on every render, so an
 *  answer that lands in parts — a list that grows, a line swapped for a
 *  shorter one — would move it each time, and near a screen edge flip it
 *  back and forth. Grown only, the card moves only when its new size would
 *  not fit where it stands, and never back. Closing the card unmounts this,
 *  so the next opening starts at its natural size. */
export function GrowOnly({ children }: { children: ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = outerRef.current;
    const content = innerRef.current;
    if (!box || !content) return;
    let w = 0;
    let h = 0;
    const grow = () => {
      w = Math.max(w, content.offsetWidth);
      h = Math.max(h, content.offsetHeight);
      box.style.minWidth = `${w}px`;
      box.style.minHeight = `${h}px`;
    };
    grow();
    const ro = new ResizeObserver(grow);
    ro.observe(content);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outerRef}>
      <div ref={innerRef}>{children}</div>
    </div>
  );
}

/** One plate of a hover card: card paper casting the drop every tooltip does. */
export function CardPaper({ children }: { children: ReactNode }) {
  return (
    <Paper sx={(theme) => ({ p: CONTROLS.gap.toolbar, ...floatingShadow(theme) })}>
      {children}
    </Paper>
  );
}

/** Words over the card they are about, as wide as it and never wider. Where
 *  the two are taller than the window they stand SIDE BY SIDE instead: a
 *  hover cannot be scrolled, and the card's foot was cut off. Once beside,
 *  they stay so while the hover is open (as `GrowOnly`, which reads this
 *  size: a child's observer runs first, so it never sees the tall stack). */
function PlatePair({ info, children }: { info: ReactNode; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [box, words, card] = [boxRef.current, wordsRef.current, cardRef.current];
    if (!box || !words || !card) return;
    let beside = false;
    let w = 0;
    const lay = () => {
      const gap = parseFloat(getComputedStyle(box).rowGap) || 0;
      w = Math.max(w, card.offsetWidth);
      beside ||=
        words.offsetHeight + gap + card.offsetHeight > window.innerHeight - CONTROLS.tipEdge &&
        2 * w + gap <= window.innerWidth - CONTROLS.tipEdge;
      if (!beside) return;
      box.style.flexDirection = "row";
      words.style.minWidth = words.style.width = `${w}px`;
    };
    lay();
    const ro = new ResizeObserver(lay);
    ro.observe(words);
    ro.observe(card);
    return () => ro.disconnect();
  }, []);
  return (
    <Stack
      ref={boxRef}
      spacing={CONTROLS.gap.wrap}
      useFlexGap
      // A table for words keeps its width over a card that is only a name.
      sx={{ "&:has([data-incoming])": { minWidth: CONTROLS.tipMaxW } }}
    >
      {/* Zero width keeps a long line out of the stack's sizing: it wraps
          rather than stretching the card under it (a champion card twice its width
          under a Live Arena row's words). */}
      <Box ref={wordsRef} sx={{ width: 0, minWidth: "100%" }}>
        <CardPaper>{info}</CardPaper>
      </Box>
      <Box ref={cardRef} sx={{ flexShrink: 0 }}>
        {children}
      </Box>
    </Stack>
  );
}

/** The hover card's plate, for a `Tooltip`: its own plate stripped, the
 *  content on card paper. `HoverCard` and a `MenuRow`'s `hover` share it.
 *
 *  `info` is a SECOND plate over the first: what a
 *  control says about itself, above the card it explains, or beside it in a
 *  window too short for both (`PlatePair`; a
 *  champion's card stays the card it is everywhere else, never grown by a
 *  line of help). Both live in ONE popper and ONE `GrowOnly`, so they size
 *  and move as one — two poppers placed apart would each flip on their own,
 *  which is how champion cards once swapped places with nothing moving. */
function cardPlate(
  content: ReactNode,
  placement: TooltipProps["placement"] = "right",
  info?: ReactNode,
  /** The content draws its own papers (a stack of its own). */
  unframed = false,
) {
  const body = unframed ? content : <CardPaper>{content}</CardPaper>;
  return {
    placement,
    arrow: false,
    slotProps: {
      tooltip: {
        sx: { p: 0, bgcolor: "transparent", border: 0, boxShadow: "none", maxWidth: "none" },
      },
    },
    title: (
      // The Paper molding alone reads as a panel SET INTO the page; a
      // hover card floats over it, so it casts the drop every tooltip does.
      <InPlateContext value={true}>
        <GrowOnly>{info == null ? body : <PlatePair info={info}>{body}</PlatePair>}</GrowOnly>
      </InPlateContext>
    ),
  } satisfies Partial<TooltipProps>;
}

/** A hover pop-out that reads as a PANEL, not a label: the tooltip's own
 *  plate is stripped and the content sits on card paper with the molding
 *  (the global Paper frame) — "a dynamic extension of the card".
 *  For rich previews like a gear piece; plain names
 *  stay `IconLabel`. */
export function HoverCard(props: {
  content: ReactNode;
  /** Words about the control, on their own plate ABOVE `content` (see
   *  `cardPlate`) — never spliced into the card. */
  info?: ReactNode;
  placement?: TooltipProps["placement"];
  /** Stretch the hover target to FILL its slot instead of hugging content —
   *  for targets that must cover the same area as non-hover siblings (the
   *  verdict bands under gear cards: every variant covers one footprint). */
  fill?: boolean;
  /** How the hover target behaves as an item of a ONE-LINE flex row (the
   *  span around the child is the row's item, not the child): "hold" keeps
   *  its width whatever happens beside it (a glyph, a dot), "yield" gives way
   *  before its neighbours (a long name ellipses first). Absent = it shrinks
   *  with the rest. */
  inRow?: "hold" | "yield";
  /** `content` draws its own card papers (a stack: words above a card). */
  unframed?: boolean;
  children: ReactNode;
}) {
  // Semi-controlled so a CLICK inside the target dismisses the plate: the
  // pointer is acting now (opening a chip's menu, starting a drag), and a
  // plate that lingers sits exactly where the menu lands — a slot tile's
  // champion card covered its own plan menu. The next hover brings it back.
  const [open, setOpen] = useState(false);
  // The plate this card sits inside, if any: its words join this card's
  // stack and it stays shut while this card is open (`PlateHostContext`).
  const host = use(PlateHostContext);
  // Held from an effect, never while rendering (a render must not set the
  // host's state), and let go when this card closes or unmounts while open
  // — or the host's plate would stay shut for good. Paired: the host counts
  // its holds, so only an open card takes one.
  const hold = host?.hold;
  useEffect(() => {
    if (!hold || !open) return;
    hold(true);
    return () => hold(false);
  }, [hold, open]);
  // No content, no card — and no wrapper: the child renders as it would
  // without one, so a host whose hover is optional writes ONE tree.
  // The content going away also CLOSES the card: a tile drops its hover
  // while it is dragged, and a card that opened at the press (its enter
  // delay outlives the mousedown that closes it) otherwise comes back open
  // the moment the hover returns, wherever the tile now stands.
  if (props.content == null) {
    if (open) setOpen(false);
    return <>{props.children}</>;
  }
  const info =
    host == null ? (
      props.info
    ) : props.info == null ? (
      host.words
    ) : (
      <Stack spacing={CONTROLS.gap.wrap}>
        {host.words}
        {props.info}
      </Stack>
    );
  return (
    <Tooltip
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      {...cardPlate(props.content, props.placement, info, props.unframed)}
    >
      <Box
        component="span"
        onMouseDownCapture={() => setOpen(false)}
        sx={{
          display: "inline-flex",
          minWidth: 0,
          maxWidth: "100%",
          ...(props.inRow === "hold" && { flex: "none" }),
          ...(props.inRow === "yield" && { flexShrink: CONTROLS.plans.chip.yields }),
          ...(props.fill && {
            // Block-level: an inline box rides the text BASELINE, so its
            // descender gap pushes the target past a fixed-height slot and
            // the slot's overflow clip shaves the bottom border.
            display: "flex",
            width: CONTROLS.fill,
            height: CONTROLS.fill,
            "& > *": { flex: 1 },
          }),
        }}
      >
        {props.children}
      </Box>
    </Tooltip>
  );
}

/**
 * The boundary between a SIDE LIST and the page beside it: drag it to size
 * the list, and let go far enough under its minimum and the list FOLDS AWAY.
 *
 * `width` is the list's width, 0 = folded. The host owns it (and where it is
 * remembered); this is the gesture and the affordance.
 *
 *  - NOTHING IS DRAWN WHILE THE LIST IS OPEN: no rule
 *    — two panes already end where they end — and no grip either. The
 *    boundary is an invisible strip that takes the drag and wears the resize
 *    cursor; a double click on it folds.
 *  - A drag follows the pointer between `min` and `max`. Under `foldBelow` it
 *    folds to 0; between that and `min` it rests AT `min` — a list a third of
 *    its width is not a smaller list, it is a broken one, so there is no
 *    width in between.
 *  - FOLDED, IT TAKES NO ROOM AT ALL. Open, the control is `gap` wide — the
 *    breathing space between the panes; folded it is 0, so the page beside it
 *    starts where the list did, as if there had never been one. The grab
 *    strip is laid OVER the boundary rather than in the row, so it is still
 *    there on the page's own edge — and THE CHEVRON GRIP appears with it, the
 *    only sign a list exists: a tab hanging on the edge of whatever stands
 *    to the host's left (the app's navigation), accent-coloured,
 *    pointing at where the list will open, never a word (the hover says it). A PRESS re-opens the list
 *    at the width it was folded from, a DRAG pulls it out, exactly as a drag
 *    on the strip does; which one a gesture was is decided by whether the
 *    pointer travelled.
 *  - THE DRAG MOVES THE DOM, NOT THE HOST'S STATE, until it is let go. The
 *    host is a whole page: a state write per pointer move rendered it — and
 *    then again when the page beside the list noticed it had been resized —
 *    far more often than it could keep up with, and the boundary fell seconds
 *    behind the pointer. So a drag writes `pane`'s
 *    width once per frame and says `onWidth` ONCE, on release.
 *  - Keys, for the same reach without a mouse: ← → size it, Enter folds.
 */
export function PaneSplitter({
  width,
  onWidth,
  pane,
  open: openWidth,
  min,
  max,
  foldBelow,
  labels,
}: {
  width: number;
  onWidth: (next: number) => void;
  /** The list this sizes — what a drag writes to while it is in flight. */
  pane: { readonly current: HTMLElement | null };
  /** The width it opens at when nothing better is known. */
  open: number;
  min: number;
  max: number;
  foldBelow: number;
  /** Catalog text: the grip's hover and name, and what the boundary is. */
  labels: { unfold: string; resize: string };
}) {
  const folded = width <= 0;
  /** The width to come back to: the last one the list really had. */
  const lastOpenRef = useRef(folded ? openWidth : width);
  useEffect(() => {
    if (width > 0) lastOpenRef.current = width;
  }, [width]);
  /** Whether the gesture in flight has TRAVELLED — what tells a drag that
   *  started on the grip from a press of it. Read by the grip's click, which
   *  the browser fires after the pointer comes up either way. */
  const travelledRef = useRef(false);
  /** The drag in flight's own ending, or null — see `end` below. */
  const dragEndRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragEndRef.current?.(), []);
  const settle = (raw: number) => (raw < foldBelow ? 0 : Math.min(max, Math.max(min, raw)));
  const toggle = () => onWidth(folded ? lastOpenRef.current : 0);
  const S = CONTROLS.splitter;
  /** WHERE THE FOLDED TAB STANDS, in window coordinates: on the neighbour to
   *  the host's left — the app's navigation — hanging inside its right edge
   *  ("on the nav bar"), level with the boundary's
   *  middle.
   *
   *  MEASURED, because that neighbour is not this control's to lay out: the
   *  neighbour ends where the page's own SCROLL BOX begins, which is also the
   *  box that would clip the tab were it drawn inside — so that box's left
   *  edge is the answer. (Not arithmetic on the padding: the theme's spacing
   *  is a CSS expression, not a number of pixels.) Clamped to the window, so
   *  where no neighbour stands (the nav slides away on a narrow window) the
   *  tab rests on the window's own edge instead. */
  const barRef = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!folded || !bar) return;
    let box: HTMLElement | null = bar.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
    const read = () => {
      const r = bar.getBoundingClientRect();
      const edge = (box ?? bar).getBoundingClientRect().left;
      setAt({ left: Math.max(0, edge - S.tab), top: r.top + r.height / 2 });
    };
    // An observer reports once on `observe`, so the first read is its own —
    // and the window's resize covers a move that changes no size of the bar.
    const ro = new ResizeObserver(read);
    ro.observe(bar);
    window.addEventListener("resize", read);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [folded, S.tab]);
  return (
    <Box
      ref={barRef}
      role="separator"
      aria-label={labels.resize}
      aria-orientation="vertical"
      aria-valuenow={Math.round(width)}
      aria-valuemin={0}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // A drag still standing is ended first: two never run at once.
        dragEndRef.current?.();
        const bar = e.currentTarget;
        const startX = e.clientX;
        const startW = width;
        let latest = startW;
        let frame = 0;
        travelledRef.current = false;
        /** The drag, painted: straight onto the list and this bar. `flex`
         *  rather than "" while it shows — a list dragged OUT of the fold is
         *  still `display: none` by its class until the release commits. */
        const paint = () => {
          frame = 0;
          const el = pane.current;
          if (el) {
            el.style.width = `${latest}px`;
            el.style.display = latest <= 0 ? "none" : "flex";
          }
          bar.style.flexBasis = `${latest <= 0 ? 0 : S.gap}px`;
          bar.setAttribute("aria-valuenow", String(Math.round(latest)));
        };
        const move = (ev: PointerEvent) => {
          // THE RELEASE WAS MISSED: a drag let go outside the window (folding
          // takes the pointer straight at its left edge) is never told so,
          // and the first move back inside arrives with no button down.
          if (ev.buttons === 0) return end();
          const dx = ev.clientX - startX;
          if (!travelledRef.current) {
            if (Math.abs(dx) < S.travel) return;
            travelledRef.current = true;
            // Captured only once it IS a drag: capturing on the way down
            // would take the grip's own click away from it.
            bar.setPointerCapture(ev.pointerId);
          }
          latest = settle(startW + dx);
          if (!frame) frame = requestAnimationFrame(paint);
        };
        /** Ends the drag, ONCE, however it ended — a release, a cancel, a
         *  lost capture, the window losing focus, a release nobody heard, or
         *  the next press finding this one still standing. A drag left
         *  half-ended kept its listeners and its start point: every later
         *  drag then ran against it, and the list it had hidden in the DOM
         *  was still open as far as the host knew — no list and no chevron. */
        const end = () => {
          if (dragEndRef.current !== end) return;
          dragEndRef.current = null;
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", end);
          window.removeEventListener("pointercancel", end);
          window.removeEventListener("blur", end);
          bar.removeEventListener("lostpointercapture", end);
          if (frame) cancelAnimationFrame(frame);
          if (travelledRef.current) {
            // The host's turn, once: it renders the same width the drag left
            // on screen, so handing the styles back changes nothing visible.
            onWidth(latest);
            const el = pane.current;
            if (el) {
              el.style.width = "";
              el.style.display = "";
            }
            bar.style.flexBasis = "";
          }
          // Cleared AFTER the click this pointer-up is about to fire, which
          // is what reads it — left standing, the next press of the grip from
          // the keyboard would be taken for the tail of this drag.
          setTimeout(() => (travelledRef.current = false), 0);
        };
        dragEndRef.current = end;
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
        window.addEventListener("blur", end);
        bar.addEventListener("lostpointercapture", end);
      }}
      onDoubleClick={(e) => {
        if (!(e.target as HTMLElement).closest("button")) toggle();
      }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        if (e.key === "Enter") return toggle();
        const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (dir === 0) return;
        e.preventDefault();
        // From folded, → opens it; stepping left off the minimum folds it.
        const raw = (folded ? 0 : width) + dir * S.step;
        onWidth(folded && dir > 0 ? lastOpenRef.current : raw < min ? 0 : Math.min(max, raw));
      }}
      sx={{
        position: "relative",
        // The ONLY room it takes: the gap between the panes, and none folded.
        flex: `0 0 ${folded ? 0 : S.gap}px`,
        alignSelf: "stretch",
        outline: "none",
        // Over the page beside it, which it overlaps by half a grip.
        zIndex: 1,
        "&:focus-visible button": { borderColor: "primary.main" },
      }}
    >
      {/* THE GRAB STRIP, laid over the boundary rather than in the row, so it
          is the same strip whether the control is `gap` wide or nothing. */}
      <Box
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: "50%",
          width: `${S.w}px`,
          transform: "translateX(-50%)",
          cursor: "col-resize",
          touchAction: "none",
        }}
      />
      {/* ONLY WHILE FOLDED: open, the list itself says it is there. Still a
          CHILD of the separator though it is drawn elsewhere, so its press
          and its drag reach the handlers above like the strip's do. */}
      {folded && at && (
        <IconLabel label={labels.unfold} detail={labels.resize}>
          <IconButton
            aria-label={labels.unfold}
            onClick={() => {
              // The click that ends a DRAG is not a press of the button.
              if (!travelledRef.current) toggle();
            }}
            sx={(theme) => ({
              // FIXED, at a measured spot: the host scrolls, and a scroll
              // container clips at its padding — the neighbour this stands
              // on is outside it.
              position: "fixed",
              left: at.left,
              top: at.top,
              transform: "translateY(-50%)",
              // Under a neighbour that floats in over the page (the nav on a
              // narrow window), over one that simply stands there.
              zIndex: theme.zIndex.appBar - 1,
              width: S.tab,
              height: S.tabH,
              p: 0,
              // A TAB on the neighbour's own edge: square where it meets
              // that edge, round where it reaches into the neighbour.
              borderRadius: `${S.tab / 2}px 0 0 ${S.tab / 2}px`,
              border: CONTROLS.hairline,
              borderRight: 0,
              borderColor: "divider",
              bgcolor: "background.default",
              cursor: "col-resize",
              touchAction: "none",
              // The ONLY sign the list exists — so it wears the accent rather
              // than waiting quietly for a hover.
              color: "primary.main",
              "&:hover": { bgcolor: "background.default", borderColor: "primary.main" },
            })}
          >
            <ChevronRightRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
          </IconButton>
        </IconLabel>
      )}
    </Box>
  );
}

/**
 * A `SectionTitle` that OPENS something: the same gold header, plus a chevron
 * that turns and an optional count of what is inside.
 *
 * For a list long enough that its groups have to fold — the stage picker's
 * rail is 14 areas over 73 regions, which as a flat list is a scroll with no
 * shape. A header is not a choice: clicking it discloses, it never selects, so
 * it is a plain button rather than a `ToggleButton`, and it carries
 * `aria-expanded` rather than a pressed state.
 *
 * It also carries the app's FOLDING GESTURE — Ctrl/⌘-click or right-click for
 * "every sibling too" — so a disclosure never has to reinvent it. The host
 * decides what that means by honouring (or ignoring) `onToggle`'s `all`.
 */
export function DisclosureTitle({
  label,
  shown,
  open,
  count,
  onToggle,
}: {
  /** A STRING, not nodes: it is both the visible title and the control's
   *  accessible name. `SectionTitle` prepends a ◆ through CSS `content`, which
   *  Chromium folds into the computed name — so the name is set explicitly
   *  here rather than left as "◆ Dungeons 18". */
  label: string;
  /** What the row SHOWS in place of `label`, where the words carry markup
   *  of their own (a shipped doc's chapter, its search hits marked). The
   *  same words: `label` stays the name and the cut text's hover. */
  shown?: ReactNode;
  open: boolean;
  /** What folding it away would hide. Omit where the number says nothing. */
  count?: number;
  /** `all` = the user asked for EVERY sibling group to take this one's new
   *  state (Ctrl/⌘-click or right-click). A disclosure with no siblings can
   *  ignore the flag; one in a list of its own kind should honour it. */
  onToggle: (all: boolean) => void;
}) {
  const t = useT();
  const fold = useControlMenus();
  return (
    <>
      <Box
        component="button"
        type="button"
        onClick={(e: React.MouseEvent) => onToggle(e.ctrlKey || e.metaKey)}
        // The app's one FOLDING GESTURE (gear headers;
        // brought to every disclosure): Ctrl/⌘ asks for all of
        // them, and the right-click's menu offers both.
        {...fold.bind(label, foldRows(t, open, onToggle))}
        aria-expanded={open}
        aria-label={plainName(label)}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          width: "100%",
          p: 0,
          background: "none",
          border: 0,
          cursor: "pointer",
          textAlign: "left",
          color: "inherit",
          font: "inherit",
          // A phone's disclosure is a row of
          // its own, a touch target for real.
          [`html[${TOUCH_ATTR}] &`]: { minHeight: CONTROLS.layout.touch },
        }}
      >
        <FoldChevron open={open} sx={{ color: GOLD_LIT }} />
        <SectionTitle text={label}>{shown ?? label}</SectionTitle>
        {count != null && (
          <Typography variant="tint" sx={{ ml: "auto" }} aria-hidden>
            {count}
          </Typography>
        )}
      </Box>
      {fold.menu}
    </>
  );
}

/** The chevron every fold wears: pointing right while shut, turned down
 *  while open. `sx` adds the host's colour or size. */
export function FoldChevron({ open, sx }: { open: boolean; sx?: object }) {
  return (
    <ChevronRightRounded
      fontSize="small"
      sx={{
        transform: open ? "rotate(90deg)" : "none",
        transition: "transform 120ms ease",
        ...sx,
      }}
    />
  );
}

/**
 * An ACCORDION group's header bar — the Gear screen's look: a paper bar on a
 * divider border, chevron, optional art, the name and a count. Its bottom
 * edge squares off while open, so what it holds hangs off it. A nested group
 * (`depth` 1) is inset by one indent, the only thing that tells the levels
 * apart. Carries the folding gesture: Ctrl/⌘-click or its right-click menu
 * for "every sibling too" — the host decides what the siblings are.
 */
export function FoldBar(props: {
  /** The name, and the control's accessible name. */
  label: string;
  open: boolean;
  /** Art before the name (a set's icon, a relic's). */
  icon?: ReactNode;
  /** What folding it hides, after the name: a number or a short line. */
  count?: ReactNode;
  depth?: number;
  onToggle: (all: boolean) => void;
  /** A control at the bar's right end (the fold-everything glyph on a
   *  top-level bar). Beside the bar's button, never inside it. */
  end?: ReactNode;
  /** What the group's name stands for, on hover (a set's bonus text). The
   *  bar shows its own words, so the hover is an `Explainer`: no title. */
  tip?: ReactNode;
}) {
  const t = useT();
  const fold = useControlMenus();
  const frame = {
    bgcolor: "background.paper",
    border: CONTROLS.hairline,
    borderColor: "divider",
    borderBottomLeftRadius: props.open ? 0 : undefined,
    borderBottomRightRadius: props.open ? 0 : undefined,
  };
  // The end control sits IN the bar's frame,
  // beside the button, not laid over it — a tap on one never lands on both.
  const framed = props.end != null;
  return (
    <Box
      // A list's group heading is the list itself (the UX survey's measures).
      data-content-row=""
      sx={{
        display: "flex",
        position: "relative",
        alignItems: "center",
        pl: (props.depth ?? 0) * CONTROLS.inspector.nestIndent,
        ...(framed && { borderRadius: 1, ...frame }),
      }}
    >
      <Button
        fullWidth
        variant="text"
        onClick={(e) => props.onToggle(e.ctrlKey || e.metaKey)}
        {...fold.bind(props.label, foldRows(t, props.open, props.onToggle))}
        // The fold as a fact a reader (or a spec) can ask for: the chevron
        // alone is a picture.
        aria-expanded={props.open}
        sx={{
          flex: 1,
          justifyContent: "flex-start",
          gap: CONTROLS.gap.toolbar,
          color: "text.primary",
          ...(!framed && frame),
          // A long name or count wraps inside the bar, never under the end.
          ...(framed && {
            minWidth: 0,
            flexWrap: "wrap",
            rowGap: 0,
            textAlign: "start",
            height: "auto",
            minHeight: CONTROLS.buttonHeight,
          }),
        }}
      >
        {props.open ? (
          <ExpandMoreRounded sx={{ color: "text.secondary" }} />
        ) : (
          <ChevronRightRounded sx={{ color: "text.secondary" }} />
        )}
        {/* The hover anchors on the icon and name, not the bar: a
              full-width anchor put the plate at the far end of the row. */}
        <Explainer tip={props.tip}>
          <Box
            component="span"
            sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.toolbar }}
          >
            {props.icon}
            <Typography variant="body" sx={{ fontWeight: 600 }}>
              {props.label}
            </Typography>
          </Box>
        </Explainer>
        {props.count != null && (
          <Typography variant="hint" component="span">
            {props.count}
          </Typography>
        )}
      </Button>
      {props.end != null && (
        <Box
          sx={
            framed
              ? { flexShrink: 0, pr: CONTROLS.gap.wrap }
              : {
                  position: "absolute",
                  right: CONTROLS.gap.wrap,
                  top: "50%",
                  transform: "translateY(-50%)",
                }
          }
        >
          {props.end}
        </Box>
      )}
      {fold.menu}
    </Box>
  );
}

/** A fold's menu (`useControlMenus`): this one, or all of its kind, the way
 *  a click would take it. Ctrl/⌘-click does the second at once. */
export function foldRows(
  t: TranslateFn,
  open: boolean,
  run: (all: boolean) => void,
  /** Why the fold cannot act now; both rows stand dimmed with it. */
  dead?: string,
): ControlMenuRow[] {
  return [
    {
      label: t(open ? "fold.collapseThis" : "fold.expandThis"),
      icon: open ? <MenuIcon of="fold" /> : <MenuIcon of="unfold" />,
      hint: t("gesture.click"),
      reads: true,
      dead,
      run: () => run(false),
    },
    {
      label: t(open ? "fold.collapseAll" : "fold.expandAll"),
      icon: open ? <MenuIcon of="foldAll" /> : <MenuIcon of="unfoldAll" />,
      hint: t("gesture.ctrlClick"),
      reads: true,
      dead,
      run: () => run(true),
    },
  ];
}

/** Folds `key`, or — the "all of them" gesture — it and its `siblings`, the
 *  way `key` goes. */
export function toggleFold(
  prev: ReadonlySet<string>,
  key: string,
  siblings: readonly string[],
  all: boolean,
): Set<string> {
  const fold = !prev.has(key);
  const next = new Set(prev);
  for (const k of all ? siblings : [key]) {
    if (fold) next.add(k);
    else next.delete(k);
  }
  return next;
}

/** Folds every one of `keys`, or unfolds them all when every one already is
 *  folded — what a `FoldAllButton` press does. */
export function foldEvery(prev: ReadonlySet<string>, keys: readonly string[]): Set<string> {
  const unfold = keys.every((k) => prev.has(k));
  const next = new Set(prev);
  for (const k of keys) {
    if (unfold) next.delete(k);
    else next.add(k);
  }
  return next;
}

/** A page's fold-everything glyph: collapses every group, or expands them
 *  all once every one is folded. The hover names the header gesture that
 *  does the same without leaving the list. */
export function FoldAllButton(props: {
  /** Every group is folded — the press expands. */
  allFolded: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const t = useT();
  const label = t(props.allFolded ? "fold.expandEvery" : "fold.collapseEvery");
  return (
    <MaybeIconLabel label={label} detail={t("fold.everyGesture")}>
      <IconButton aria-label={plainName(label)} disabled={props.disabled} onClick={props.onToggle}>
        {props.allFolded ? (
          <UnfoldMoreRounded fontSize="small" />
        ) : (
          <UnfoldLessRounded fontSize="small" />
        )}
      </IconButton>
    </MaybeIconLabel>
  );
}

/** Gold small-caps section title between diamonds — the game's own
 *  section-header idiom (Stuck skin, proposal §6). Colors come from the
 *  skin CSS vars set per scheme in theme.ts. */
export function SectionTitle({
  children,
  text,
}: {
  children: ReactNode;
  /** The words of `children` where they are not a plain string (marked-up
   *  text), so a cut title can still be unrolled. */
  text?: string;
}) {
  // Only a plain string can be unrolled, and only a string that is actually
  // CUT earns a hover — `TruncatedText` measures both. The title keeps its
  // own markup here (the diamond, the gold, the block ellipsis) rather than
  // delegating to it, so the hover is wrapped around the finished line.
  const title = text ?? (typeof children === "string" ? children : undefined);
  return (
    <MeasuredHover label={title ?? ""}>
      {(ref) => (
        <Typography
          ref={ref}
          variant="overline"
          sx={{
            lineHeight: 1.6,
            letterSpacing: 1.5,
            color: GOLD_TITLE,
            // ONE line, ellipsed. A title is a NAME, and a user-named thing can
            // be arbitrarily long — a team named after its whole roster wrapped
            // to three lines and shoved the card's actions down with it.
            // `minWidth: 0` so it can actually shrink inside
            // the title row's flex, rather than pushing the badge off the edge.
            minWidth: 0,
            // A BLOCK, not the `span` the overline role renders as (a long team name
            // gave the Equip dialog a horizontal scrollbar). Inside a flex row a
            // span is blockified and ellipses; in a plain box it stays inline,
            // `overflow: hidden` means nothing to it, and `nowrap` runs it out past
            // the edge instead.
            display: "block",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            "&::before": {
              content: '"◆ "',
              color: GOLD_LIT,
              fontSize: "0.7em",
              verticalAlign: "0.15em",
            },
            // A title is all capitals: "middle" centres the ⓘ on the
            // lower-case letters a label has, a pixel below these. Measured
            // in champ-own-aura.spec.ts.
            "& [data-testid='info-tip']": { verticalAlign: "-0.2em" },
          }}
        >
          {/* A team's name in a title stands apart from the words around it
              (`markName`). */}
          {typeof children === "string" ? nameMarks(children) : children}
        </Typography>
      )}
    </MeasuredHover>
  );
}

/** The app's own name. A NAME, never translated — and spelled once, because
 *  its casing is easy to get wrong by hand. */
export const APP_NAME = "Rüstmeister";

/**
 * THE app's masthead — the sidebar's crown, and the
 * one piece of chrome allowed to be decorative.
 *
 * It is an SVG so the ornament is geometry rather than glyph soup: a gold
 * diamond and a hairline rule flanking the name, the same ◆-and-rule
 * language `SectionTitle` speaks, drawn crisply at any DPI and any zoom.
 * The NAME ITSELF STAYS REAL TEXT (`<text>`, in the app's own wordmark
 * face) — outlining it to paths would have bought custom letterforms at the
 * price of a name that can't be selected, searched, or read by a screen
 * reader, and would have frozen the typeface the skin is supposed to own.
 *
 * Every colour is a skin var, so the masthead follows the colour scheme with
 * the rest of the app; the rule fades out so it reads as engraved rather
 * than boxed in.
 *
 * The BUILD NUMBER is NOT drawn in here: set on the
 * trailing rule it broke the rule in half and crowded the name, which is the
 * one thing the masthead exists to present. It belongs under the rule instead
 * — see `Masthead`, which stacks the two in the header cell.
 */
export function Wordmark() {
  const H = CONTROLS.wordmark.h;
  const W = CONTROLS.wordmark.w;
  const mid = H / 2;
  return (
    <Box
      component="svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={APP_NAME}
      sx={{ height: H, width: W, display: "block", overflow: "visible" }}
    >
      <defs>
        {/* The rule dissolves outward — a hard-stopped line would box the
            name in; this reads as an inlay in the panel. */}
        <linearGradient id="wordmark-rule" x1="0" x2="1">
          <stop offset="0" stopColor={GOLD_LIT} stopOpacity="0.9" />
          <stop offset="1" stopColor={GOLD_LIT} stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Leading diamond, on the text's optical centre. */}
      <path d={`M 4 ${mid} L 8 ${mid - 4} L 12 ${mid} L 8 ${mid + 4} Z`} fill={GOLD_LIT} />
      <text
        x="19"
        y={mid}
        dominantBaseline="central"
        fill={GOLD_TITLE}
        style={{
          fontFamily: FONTS.wordmark,
          fontSize: CONTROLS.wordmark.font,
          fontWeight: 700,
        }}
      >
        {APP_NAME}
      </text>
      {/* Trailing rule, from the name's end to the panel edge. */}
      <rect
        x={CONTROLS.wordmark.ruleX}
        y={mid - 0.5}
        width={W - CONTROLS.wordmark.ruleX}
        height="1"
        fill="url(#wordmark-rule)"
      />
    </Box>
  );
}

/**
 * The masthead as the sidebar wears it: the wordmark, with the BUILD NUMBER
 * tucked into the cell's bottom-right corner under the rule's fade.
 *
 * The corner is the point. On the rule the version had
 * to break it and still crowded the name; below it, the rule runs its full
 * length as drawn, and the version reads as a small tag in the leftover
 * corner of the cell — the place a build number belongs. It is set in the
 * molding's gold rather than the title's, so it is quotable in a bug report
 * and skippable at a glance.
 *
 * Absolutely positioned, so the cell's height is the wordmark's alone and
 * the app bar's baseline beside it cannot shift when the version arrives
 * (or never does — `version` is null until the backend answers, and stays
 * null if it cannot).
 */
export function Masthead({ version }: { version?: string | null }) {
  return (
    <Box sx={{ position: "relative", display: "flex", alignItems: "center" }}>
      <Wordmark />
      {version != null && (
        <Typography
          component="span"
          variant="hint"
          sx={{
            position: "absolute",
            right: 0,
            // Hangs below the wordmark's own box, into the air the 48px
            // header cell leaves under a 24px mark — offset so it sits IN
            // that air rather than on the cell's bottom rule.
            top: `calc(100% + ${CONTROLS.wordmark.versionDrop}px)`,
            lineHeight: 1,
            color: GOLD_LIT,
            fontSize: CONTROLS.wordmark.versionFont,
            fontWeight: 600,
            letterSpacing: "0.02em",
            opacity: 0.8,
            pointerEvents: "none",
          }}
        >
          v{version}
        </Typography>
      )}
    </Box>
  );
}

/** The game's rich-text description → styled spans: `<color=#…>` tokens
 *  (buff/effect names) keep the game's OWN color — that color is game data,
 *  not our styling — and read bold; every other tag is markup for the
 *  game's renderer and drops (plain-stripped text
 *  read too flat). Skill AND mastery descriptions render through this.
 *  `mark` may put art before a bracketed token ("[Decrease DEF]" → its
 *  effect icon); it gets the name inside the brackets, null for none.
 *  `vocabulary`: a text the game writes WITHOUT colour tokens (a gear set's)
 *  gets its buff, debuff and stat-bonus words coloured by what the game's
 *  vocabulary knows (`gameTextMarks`) — the same bold run, in the buff,
 *  debuff or stat colour. */
export function formatGameRichText(
  text: string,
  mark?: ((name: string) => ReactNode) | null,
  vocabulary = false,
): ReactNode[] {
  // The game's own paragraphs (`cleanGameText` keeps its line breaks): one
  // block per line, a gap where the text left a blank line — the way the
  // game lays a blessing's "High Awakening Bonus" out on its own.
  // A one-line text stays inline, so a label can hold it.
  const lines = text.split("\n");
  if (lines.length === 1) return richSpans(text, "", mark, vocabulary);
  const out: ReactNode[] = [];
  let gap = false;
  lines.forEach((line, i) => {
    if (line.trim() === "") {
      gap = true;
      return;
    }
    out.push(
      <Box
        key={`p${i}`}
        component="span"
        sx={{ display: "block", mt: gap && out.length > 0 ? CONTROLS.gap.wrap : 0 }}
      >
        {richSpans(line, `p${i}-`, mark, vocabulary)}
      </Box>,
    );
    gap = false;
  });
  return out;
}

/** One line of game text, its colour tokens styled and every other tag
 *  dropped. */
function richSpans(
  text: string,
  keyPrefix: string,
  mark?: ((name: string) => ReactNode) | null,
  vocabulary = false,
): ReactNode[] {
  const out: ReactNode[] = [];
  const color = /<color=(#[0-9a-fA-F]{3,8})>([\s\S]*?)<\/color>/g;
  let last = 0;
  let key = 0;
  const plain = (run: string) => {
    if (!vocabulary) return out.push(run);
    for (const m of gameTextMarks(run)) {
      const color =
        m.kind != null
          ? EFFECT_CATEGORY_COLOR[m.kind]
          : m.stat != null
            ? STAT_COLOR_BY_NAME[m.stat]
            : null;
      out.push(
        color ? (
          <Box key={`${keyPrefix}${key++}`} component="span" sx={{ color, fontWeight: 600 }}>
            {m.text}
          </Box>
        ) : (
          m.text
        ),
      );
    }
  };
  for (let m = color.exec(text); m != null; m = color.exec(text)) {
    if (m.index > last) plain(stripGameRichText(text.slice(last, m.index)));
    const inner = stripGameRichText(m[2]);
    const bracket = /^\[(.+)\]$/.exec(inner);
    const art = bracket && mark ? mark(bracket[1]) : null;
    out.push(
      <Box
        key={`${keyPrefix}${key++}`}
        component="span"
        // The icon stays on its word's line.
        sx={{
          // The game paints for a dark page; on a light theme the same hue
          // takes a darker step (`INK_KEEP` is all of it on the dark ones).
          color: `color-mix(in srgb, ${m[1]} ${INK_KEEP}, black)`,
          fontWeight: 600,
          whiteSpace: art ? "nowrap" : undefined,
        }}
      >
        {art && (
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              verticalAlign: "text-bottom",
              mr: CONTROLS.gap.wrap,
              // Art that drew nothing leaves no gap.
              "&:empty": { display: "none" },
            }}
          >
            {art}
          </Box>
        )}
        {inner}
      </Box>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) plain(stripGameRichText(text.slice(last)));
  return out;
}

/** The same text with every game markup tag dropped — for hover plates and
 *  anywhere else that takes a plain string. */
export function stripGameRichText(text: string): string {
  return text.replace(/<[^>]+>/g, "");
}

// ---------------------------------------------------------------------------
// Shipped docs, rendered in the app (About / What's new).
// ---------------------------------------------------------------------------

/** One parsed block of a shipped doc. The grammar has no nesting: these are
 *  the only shapes `userDocs/README.md` and `userDocs/HISTORY.md` use. */
type DocBlock =
  | { kind: "heading"; level: 2 | 3 | 4; text: string }
  | { kind: "para"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "rule" };

/** A `| a | b |` row split into cells — outer pipes dropped, cells trimmed. */
function docTableCells(line: string): string[] {
  return line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** True for a table's `| --- | :--: |` separator, the row that says "the line
 *  above was a header" rather than carrying content. */
function isDocTableDivider(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-");
}

/**
 * A shipped doc's source → blocks.
 *
 * Line-based on purpose: both docs are hard-wrapped at ~76 columns, so the
 * rule that actually matters is that a wrapped continuation joins what it
 * continues instead of starting something new.
 *
 * An H1 is DROPPED — it repeats the app's own name, and the dialog showing
 * this already carries the title (a thing is named once).
 */
function parseDocBlocks(source: string): DocBlock[] {
  const out: DocBlock[] = [];
  // Strip a BOM: it would defeat the `#` match on the very first line.
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);

  // The block being accumulated across wrapped lines, flushed on a blank line
  // or when a new block starts.
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flush = () => {
    if (para.length > 0) {
      out.push({ kind: "para", text: para.join(" ") });
      para = [];
    }
    if (list != null) {
      out.push({ kind: "list", ordered: list.ordered, items: list.items });
      list = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      flush();
      continue;
    }

    // A table is the one multi-line block read ahead of the cursor, because
    // its header only becomes a header once the divider row below confirms it.
    if (trimmed.startsWith("|") && isDocTableDivider(lines[i + 1] ?? "")) {
      flush();
      const head = docTableCells(trimmed);
      const rows: string[][] = [];
      i += 2; // past the header and its divider
      for (; i < lines.length && lines[i].trim().startsWith("|"); i++) {
        rows.push(docTableCells(lines[i].trim()));
      }
      i--; // the loop's own i++ consumes the terminator
      out.push({ kind: "table", head, rows });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading != null) {
      flush();
      const level = heading[1].length;
      // H1 is the doc's own title — the dialog already says it.
      if (level === 1) continue;
      out.push({ kind: "heading", level: level === 2 ? 2 : level === 3 ? 3 : 4, text: heading[2] });
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flush();
      out.push({ kind: "rule" });
      continue;
    }

    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed);
    const numbered = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (bullet != null || numbered != null) {
      const ordered = numbered != null;
      const text = (bullet?.[1] ?? numbered?.[1]) as string;
      // A list of a different kind ends the one before it.
      if (list != null && list.ordered !== ordered) flush();
      if (para.length > 0) flush();
      if (list == null) list = { ordered, items: [] };
      list.items.push(text);
      continue;
    }

    // Anything else continues what it follows: an indented wrap under a
    // bullet belongs to that bullet, otherwise it is more of the paragraph.
    if (list != null) list.items[list.items.length - 1] += ` ${trimmed}`;
    else para.push(trimmed);
  }
  flush();
  return out;
}

/** A run of a doc line's inline text: plain, `**bold**` or backticked code. */
type DocRun = { text: string; kind: "plain" | "bold" | "code" };

/** Inline `**bold**` and backticked code → runs. The block grammar's inline
 *  half; the same shape `formatGameRichText` uses for the game's markup. */
function docRuns(text: string): DocRun[] {
  const out: DocRun[] = [];
  const inline = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  for (let m = inline.exec(text); m != null; m = inline.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), kind: "plain" });
    out.push(m[1] != null ? { text: m[1], kind: "bold" } : { text: m[2], kind: "code" });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), kind: "plain" });
  return out;
}

/** What a reader SEES of a doc line: its runs' text, the markup gone. A doc
 *  search reads this, never the source — `**Play**` is found by "play". */
function docShownText(text: string): string {
  return docRuns(text)
    .map((r) => r.text)
    .join("");
}

/** One hit of a doc search inside one line: `[start, end)` in the line's
 *  shown text, and its number in the whole doc (what "3 of 12" counts). */
type DocHit = { start: number; end: number; index: number };
const NO_DOC_HITS: readonly DocHit[] = [];

/** A hit, marked where it stands — the find yellow, or the orange of the one
 *  the search stands on (`FIND_MARK*`, theme.ts). `data-doc-hit` is what the
 *  scroll finds it by. */
function DocMark({
  index,
  current,
  children,
}: {
  index: number;
  current: boolean;
  children: ReactNode;
}) {
  const look = current ? FIND_MARK_CURRENT : FIND_MARK;
  return (
    <Box
      component="mark"
      data-doc-hit={index}
      data-doc-hit-current={current ? "" : undefined}
      sx={{ bgcolor: look.bg, color: look.fg }}
    >
      {children}
    </Box>
  );
}

/** A doc line → spans, each hit inside it marked. A hit that crosses a run's
 *  edge (half bold, half plain) is marked in both, under one number. */
function formatDocInline(
  text: string,
  hits: readonly DocHit[] = NO_DOC_HITS,
  current = -1,
): ReactNode[] {
  const out: ReactNode[] = [];
  let key = 0;
  let at = 0;
  for (const run of docRuns(text)) {
    const end = at + run.text.length;
    const parts: ReactNode[] = [];
    let from = at;
    for (const hit of hits) {
      if (hit.end <= from || hit.start >= end) continue;
      const s = Math.max(hit.start, from);
      const e = Math.min(hit.end, end);
      if (s > from) parts.push(run.text.slice(from - at, s - at));
      parts.push(
        <DocMark key={key++} index={hit.index} current={hit.index === current}>
          {run.text.slice(s - at, e - at)}
        </DocMark>,
      );
      from = e;
    }
    if (from < end) parts.push(run.text.slice(from - at));
    if (run.kind === "bold") {
      out.push(
        <Box key={key++} component="span" sx={{ fontWeight: 600 }}>
          {parts}
        </Box>,
      );
    } else if (run.kind === "code") {
      // A path, a setting name, a folder — machine text, so the mono role.
      out.push(
        <Typography key={key++} component="span" variant="mono">
          {parts}
        </Typography>,
      );
    } else {
      out.push(<Fragment key={key++}>{parts}</Fragment>);
    }
    at = end;
  }
  return out;
}

/** Where a block's hits are looked up while it renders: its line `key`
 *  (`docLines`) → that line's hits. */
type DocHitsOf = (key: string) => readonly DocHit[];
const NO_HITS_OF: DocHitsOf = () => NO_DOC_HITS;

/** One parsed block, in the app's own voice. `line` is the block's key
 *  prefix in `docLines`, under which its hits are found. */
function DocBlockView({
  block,
  line,
  hitsOf = NO_HITS_OF,
  current = -1,
}: {
  block: DocBlock;
  line: string;
  hitsOf?: DocHitsOf;
  current?: number;
}) {
  const inline = (text: string, key: string) => formatDocInline(text, hitsOf(key), current);
  switch (block.kind) {
    case "heading":
      // A `##` is a chapter's fold row (`DocMarkdown`); what reaches here is
      // the `###` inside a chapter, which stays with it and never folds, and
      // the `####` under one.
      return block.level === 2 ? (
        <SectionTitle>{inline(block.text, line)}</SectionTitle>
      ) : (
        <Typography variant={block.level === 3 ? "heading" : "label"}>
          {inline(block.text, line)}
        </Typography>
      );
    case "para":
      return <Typography variant="note">{inline(block.text, line)}</Typography>;
    case "list":
      return (
        <Stack sx={{ gap: CONTROLS.gap.wrap }}>
          {block.items.map((item, i) => (
            <Stack key={i} direction="row" sx={{ gap: CONTROLS.gap.wrap }}>
              {/* The marker sits in a fixed column so wrapped lines align
                  under the text rather than under the bullet. */}
              <Typography
                variant="note"
                sx={{ width: CONTROLS.rowIndexW, flexShrink: 0, textAlign: "right" }}
              >
                {block.ordered ? `${i + 1}.` : "•"}
              </Typography>
              <Typography variant="note">{inline(item, `${line}.${i}`)}</Typography>
            </Stack>
          ))}
        </Stack>
      );
    case "table":
      // Too wide for its page, it scrolls
      // sideways in its own box under its pinned first column.
      return (
        <TableScroller stickyFirstCol>
          <Table>
            <TableHead>
              <TableRow>
                {block.head.map((cell, i) => (
                  <TableCell key={i}>
                    <Typography variant="label">{inline(cell, `${line}.h${i}`)}</Typography>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {block.rows.map((row, r) => (
                <TableRow key={r}>
                  {row.map((cell, c) => (
                    <TableCell key={c}>
                      <Typography variant="note">{inline(cell, `${line}.${r}.${c}`)}</Typography>
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroller>
      );
    case "rule":
      return <Divider />;
  }
}

/**
 * A shipped doc in CHAPTERS: the text before the first `##` (the title and
 * the intro, which never fold), then one chapter per `##` with everything
 * under it — its `###` subsections included, which stay inside it.
 */
type DocChapter = { title: string | null; blocks: DocBlock[] };

function docChapters(blocks: DocBlock[]): DocChapter[] {
  const out: DocChapter[] = [{ title: null, blocks: [] }];
  for (const block of blocks) {
    if (block.kind === "heading" && block.level === 2) out.push({ title: block.text, blocks: [] });
    else out[out.length - 1].blocks.push(block);
  }
  return out;
}

/** Every line of a chapter a search reads, in reading order, as `[key,
 *  source]`: "t" its title, "i" block i, "i.j" item j of a list, "i.hj" a
 *  table's head cell, "i.r.c" a body cell. `DocBlockView` asks by the same
 *  keys, so the two cannot disagree on where a hit is. */
function docLines(chapter: DocChapter): [string, string][] {
  const out: [string, string][] = [];
  if (chapter.title != null) out.push(["t", chapter.title]);
  chapter.blocks.forEach((block, i) => {
    switch (block.kind) {
      case "heading":
      case "para":
        out.push([`${i}`, block.text]);
        break;
      case "list":
        block.items.forEach((item, j) => out.push([`${i}.${j}`, item]));
        break;
      case "table":
        block.head.forEach((cell, j) => out.push([`${i}.h${j}`, cell]));
        block.rows.forEach((row, r) =>
          row.forEach((cell, c) => out.push([`${i}.${r}.${c}`, cell])),
        );
        break;
      case "rule":
        break;
    }
  });
  return out;
}

/** A doc, folded once for searching: per chapter, its lines' keys and their
 *  shown text in the active language's lower case. */
type DocIndex = { key: string; folded: string }[][];

function docIndex(chapters: DocChapter[], fold: (text: string) => string): DocIndex {
  return chapters.map((chapter) =>
    docLines(chapter).map(([key, source]) => ({
      key,
      folded: foldInPlace(docShownText(source), fold),
    })),
  );
}

/** The fewest characters a doc search looks for: one letter would mark half
 *  the doc and find nothing anyone asked for. */
export const DOC_FIND_MIN = 2;

/** A doc search's answer: the hits per line (`"c:key"`), how many in all,
 *  which chapter each one is in, and the chapters that hold one. */
type DocFound = {
  lines: Map<string, DocHit[]>;
  count: number;
  chapterOf: number[];
  chapters: Set<number>;
};

/** Plain text, not a pattern: every place the folded `needle` stands, left
 *  to right, never two overlapping. */
function docFind(index: DocIndex, needle: string): DocFound {
  const lines = new Map<string, DocHit[]>();
  const chapterOf: number[] = [];
  const chapters = new Set<number>();
  index.forEach((chapter, c) => {
    for (const { key, folded } of chapter) {
      for (
        let at = folded.indexOf(needle);
        at >= 0;
        at = folded.indexOf(needle, at + needle.length)
      ) {
        const hits = lines.get(`${c}:${key}`) ?? [];
        hits.push({ start: at, end: at + needle.length, index: chapterOf.length });
        lines.set(`${c}:${key}`, hits);
        chapterOf.push(c);
        chapters.add(c);
      }
    }
  });
  return { lines, count: chapterOf.length, chapterOf, chapters };
}

/** A query as the search reads it: trimmed, and null below `DOC_FIND_MIN`. */
function docNeedle(query: string, fold: (text: string) => string): string | null {
  const q = query.trim();
  return q.length >= DOC_FIND_MIN ? fold(q) : null;
}

/**
 * The search `DocMarkdown` runs, outside the tree — what an agent's About
 * search answers from (`agentTools.ts`), so the agent and the dialog count
 * the same hits. `chapters` names each chapter holding one, in order; null
 * is the text before the first chapter. Null back = the query is too short.
 */
export function findInShippedDoc(
  source: string,
  query: string,
  fold: (text: string) => string,
): { count: number; chapters: (string | null)[] } | null {
  const needle = docNeedle(query, fold);
  if (needle == null) return null;
  const chapters = docChapters(parseDocBlocks(source));
  const found = docFind(docIndex(chapters, fold), needle);
  return {
    count: found.count,
    chapters: [...found.chapters].map((c) => {
      const title = chapters[c].title;
      return title == null ? null : docShownText(title);
    }),
  };
}

const NO_CHAPTERS: ReadonlySet<number> = new Set();
/** The first chapter alone open — the newest version of a history. */
const FIRST_CHAPTER: ReadonlySet<number> = new Set([1]);
const NO_OVERRIDES: ReadonlyMap<number, boolean> = new Map();

/** Scrolls `box` so `el` sits in its middle — `scrollIntoView({ block:
 *  "center" })` for this one box only, never the dialog around it. Measured
 *  through the box's own scale, so it lands right while the dialog is still
 *  flying in (a transform scales every rect, not the scroll offsets). */
function centerIn(box: HTMLElement, el: HTMLElement) {
  const boxRect = box.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const scale = box.offsetHeight > 0 && boxRect.height > 0 ? boxRect.height / box.offsetHeight : 1;
  const top = (elRect.top - boxRect.top) / scale + box.scrollTop;
  const height = elRect.height / scale;
  box.scrollTo({ top: Math.max(0, top - (box.clientHeight - height) / 2) });
}

/**
 * A shipped doc (`README.md`, `HISTORY.md`), rendered in the app.
 *
 * Deliberately NOT react-markdown or a markdown editor's preview: the input
 * is source WE author and review, not user data, so a spec-complete parser
 * buys nothing — while every element would still need mapping to a themed
 * component, which is the whole of what is above. A markdown library would
 * also arrive with its own font sizes, margins and colors, and the skin owns
 * those. The same call `formatGameRichText` makes for the game's markup.
 *
 * SUPPORTED: `##`/`###`/`####` headings, `-`/`1.` lists, GFM tables, `---` rules,
 * inline bold and code. Anything else renders as its literal source text, so
 * an authoring mistake shows up in the app instead of vanishing.
 *
 * It fills its host (a fixed-height column) and scrolls itself, under a bar
 * that never scrolls away:
 *
 * - SEARCH. The box finds plain text, case-insensitive,
 *   from `DOC_FIND_MIN` characters, in the text as SHOWN (markup gone). Every
 *   hit is marked yellow and the one it stands on orange, scrolled to the
 *   middle; Enter / Shift+Enter or the glyphs move it, Esc clears the box
 *   (the next Esc is the dialog's), Ctrl/⌘+F reaches the box from anywhere
 *   while the doc is up. The count's slot is reserved, so the bar holds
 *   still between empty, hits and none.
 * - CHAPTERS. Every `##` folds under its heading, folded on each open;
 *   the text before the first stays open. The heading is
 *   the app's fold row (`DisclosureTitle`), with its Ctrl/⌘-click and menu
 *   for all of them. A search opens every chapter holding a hit, so no hit
 *   is ever hidden (and one that finds nothing keeps them open, so nothing
 *   jumps); a fold changed during a search lasts as long as that search,
 *   and clearing it brings the reader's own folds back.
 *
 * Fold state lives here, per doc, for as long as this is mounted — the About
 * dialog mounts it per open. `find` is the search it opens on (an agent's).
 * `openFirst` opens the first chapter on arrival: What's new shows the newest
 * version's notes unfolded.
 */
export function DocMarkdown({
  source,
  find = "",
  openFirst = false,
}: {
  source: string;
  find?: string;
  openFirst?: boolean;
}) {
  const t = useT();
  const fold = useFold();
  const chapters = useMemo(() => docChapters(parseDocBlocks(source)), [source]);
  const index = useMemo(() => docIndex(chapters, fold), [chapters, fold]);
  const [query, setQuery] = useState(find);
  const needle = docNeedle(query, fold);
  const found = useMemo(() => (needle == null ? null : docFind(index, needle)), [index, needle]);
  // Where the search stands — tied to the needle and doc it was set under, so
  // a new search starts again at its first hit without an effect to reset it.
  // `n` counts the moves: Enter on the only hit still scrolls back to it.
  const [at, setAt] = useState({ needle: "", source: "", i: 0, n: 0 });
  const current =
    found == null || found.count === 0
      ? -1
      : at.needle === needle && at.source === source
        ? at.i
        : 0;
  // The reader's own folds, per doc (the dialog's two tabs keep theirs), and
  // the folds changed while a search stands, which last only as long as it.
  const [mine, setMine] = useState<ReadonlyMap<string, ReadonlySet<number>>>(() => new Map());
  const myOpen = mine.get(source) ?? (openFirst ? FIRST_CHAPTER : NO_CHAPTERS);
  const [during, setDuring] = useState<{
    needle: string;
    source: string;
    open: ReadonlyMap<number, boolean>;
  } | null>(null);
  const overrides =
    found != null && during != null && during.needle === needle && during.source === source
      ? during.open
      : NO_OVERRIDES;
  // The chapters the search holds open. A search that finds nothing keeps
  // the ones its last hits opened, so typing one letter too many moves
  // nothing on screen; clearing the box lets go of them.
  const [held, setHeld] = useState<{ source: string; open: ReadonlySet<number> }>({
    source: "",
    open: NO_CHAPTERS,
  });
  if (found != null && found.count > 0 && held.open !== found.chapters)
    setHeld({ source, open: found.chapters });
  if (found == null && held.open !== NO_CHAPTERS) setHeld({ source: "", open: NO_CHAPTERS });
  const searchOpen =
    found == null
      ? NO_CHAPTERS
      : found.count > 0
        ? found.chapters
        : held.source === source
          ? held.open
          : NO_CHAPTERS;
  const isOpen = (c: number) =>
    c === 0 || (overrides.get(c) ?? (myOpen.has(c) || searchOpen.has(c)));
  const toggle = (c: number, all: boolean) => {
    const next = !isOpen(c);
    const which = all ? chapters.map((_, i) => i).filter((i) => i > 0) : [c];
    if (found != null && needle != null) {
      const open = new Map(overrides);
      for (const i of which) open.set(i, next);
      setDuring({ needle, source, open });
      return;
    }
    const open = new Set(myOpen);
    for (const i of which) {
      if (next) open.add(i);
      else open.delete(i);
    }
    setMine(new Map(mine).set(source, open));
  };
  const go = (step: 1 | -1) => {
    if (found == null || found.count === 0 || needle == null) return;
    const i = (current + step + found.count) % found.count;
    setAt({ needle, source, i, n: at.n + 1 });
    // A hit is never hidden: a chapter folded during this search opens
    // again when the search moves into it.
    const c = found.chapterOf[i];
    if (overrides.get(c) === false) {
      const open = new Map(overrides);
      open.delete(c);
      setDuring({ needle, source, open });
    }
  };
  // The hit the search stands on, in the middle of the box — after the
  // render that opened its chapter, before the frame is painted.
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box == null || current < 0) return;
    const mark = box.querySelector<HTMLElement>(`[data-doc-hit="${current}"]`);
    if (mark != null) centerIn(box, mark);
  }, [current, needle, source, at.n]);
  // Ctrl/⌘+F reaches the box from anywhere while the doc is up — the key
  // every reader tries first, and the window's own find would search
  // nothing of a folded chapter.
  const fieldRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      fieldRef.current?.focus();
      fieldRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const hitsOf =
    (c: number): DocHitsOf =>
    (key) =>
      found?.lines.get(`${c}:${key}`) ?? NO_DOC_HITS;
  const dead = found == null || found.count === 0;
  // ONE slot for the count whatever it says (`docFindCountW`), and a space
  // while there is no search, so the bar never moves.
  const count =
    found == null
      ? " "
      : found.count === 0
        ? t("docFind.none")
        : t("docFind.count", { n: current + 1, total: found.count });
  return (
    <Stack sx={{ flex: 1, minHeight: 0 }}>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.wrap,
          flex: "none",
          pb: CONTROLS.dialog.bodyTop,
        }}
      >
        <SearchField
          inputRef={fieldRef}
          placeholder={t("docFind.placeholder")}
          value={query}
          onChange={setQuery}
          fullWidth={false}
          sx={{ width: CONTROLS.pageSearchW }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            go(e.shiftKey ? -1 : 1);
          }}
        />
        <Typography
          role="status"
          variant="hint"
          sx={{ ...TABULAR, width: CONTROLS.docFindCountW, flex: "none", textAlign: "center" }}
        >
          {count}
        </Typography>
        <MaybeIconLabel label={t("docFind.previous")} detail={t("docFind.previousDetail")}>
          <IconButton aria-label={t("docFind.previous")} disabled={dead} onClick={() => go(-1)}>
            <KeyboardArrowUpRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
          </IconButton>
        </MaybeIconLabel>
        <MaybeIconLabel label={t("docFind.next")} detail={t("docFind.nextDetail")}>
          <IconButton aria-label={t("docFind.next")} disabled={dead} onClick={() => go(1)}>
            <KeyboardArrowDownRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
          </IconButton>
        </MaybeIconLabel>
      </Stack>
      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <Stack sx={{ gap: CONTROLS.gap.toolbar }}>
          {chapters.map((chapter, c) =>
            chapter.title == null ? (
              <Fragment key={c}>
                {chapter.blocks.map((block, i) => (
                  <DocBlockView
                    key={i}
                    block={block}
                    line={`${i}`}
                    hitsOf={hitsOf(c)}
                    current={current}
                  />
                ))}
              </Fragment>
            ) : (
              <Fragment key={c}>
                <DisclosureTitle
                  label={docShownText(chapter.title)}
                  shown={formatDocInline(chapter.title, hitsOf(c)("t"), current)}
                  open={isOpen(c)}
                  onToggle={(all) => toggle(c, all)}
                />
                {isOpen(c) &&
                  chapter.blocks.map((block, i) => (
                    <DocBlockView
                      key={i}
                      block={block}
                      line={`${i}`}
                      hitsOf={hitsOf(c)}
                      current={current}
                    />
                  ))}
              </Fragment>
            ),
          )}
        </Stack>
      </Box>
    </Stack>
  );
}

/** A few lines of a shipped doc, read in place: the same drawing as
 *  `DocMarkdown`, without its search, its folds and its scroll box. */
export function DocLines({ source }: { source: string }) {
  const blocks = useMemo(() => parseDocBlocks(source), [source]);
  return (
    <Stack sx={{ gap: CONTROLS.gap.wrap, minWidth: 0 }}>
      {blocks.map((block, i) => (
        <DocBlockView key={i} block={block} line={`${i}`} hitsOf={noHits} current={-1} />
      ))}
    </Stack>
  );
}
const noHits = () => NO_DOC_HITS;

/**
 * A collection's saved filters, as `useSavedFilters` (`src/filters/presets`)
 * hands them to its FilterBar.
 *
 * The bar owns the Filter button, and the saved list hangs off that button's
 * right-click — so the parts arrive separately: the
 * pins render in the row, the menu renders itself, and the bar only has to
 * know which gesture opens it. Declared HERE rather than in the filter module
 * because it is the FilterBar's prop contract; the type is erased at build,
 * so nothing imports back the other way at runtime.
 */
export type SavedFilterCluster = {
  /** The pinned one-click buttons, for the bar's row. */
  pins: ReactNode;
  /** The menu (and the dialogs it opens); position is its own business. */
  menu: ReactNode;
  /** What the Filter button's right-click (and a pin's) opens the menu with. */
  open: (at: MenuAt) => void;
  /** How many are saved for this catalog — what the Filter button's hover
   *  says, so the gesture is discoverable without a control of its own. */
  count: number;
};

/** One active filter shown in the FilterBar's resting state. */
export type FilterBarChip = {
  key: string;
  label: ReactNode;
  onClear: () => void;
};

/**
 * The ONE filter surface (proposal §4): the resting
 * bar shows only what's ACTIVE — a Filter button, one removable chip per
 * live filter, and the result count. Every option lives in the button's
 * popover (`children`), grouped by dimension. The bar cannot overcrowd
 * because only selections render; clicking a chip's ✕ clears it.
 */
export function FilterBar({
  chips,
  summary,
  children,
  onClearAll,
  quick,
  saved,
  compact = false,
  active = false,
  summaryEnd = false,
}: {
  /** The count at the bar's right end instead of after the chips — for a
   *  bar alone in a card (the Routine page's day list), where a count beside the Filter button read as its label. */
  summaryEnd?: boolean;
  /** The bar a narrow rail can hold: Filter (its
   *  right-click still opens the saved filters) and a Clear filter while
   *  `active` — no chips, no saved pins, no summary. */
  compact?: boolean;
  /** Something narrows, chip or not (a search has none) — what shows a
   *  compact bar's Clear filter. */
  active?: boolean;
  chips: FilterBarChip[];
  /** Result summary ("312 of 1 602"). */
  summary: ReactNode;
  /** The grouped option panel inside the Filter popover. */
  children: ReactNode;
  onClearAll?: () => void;
  /** Quick filters that live IN the bar, right of the Filter button — a
   *  coarse first cut (the gear families) that would be a chore to reach
   *  through the popover every time. */
  quick?: ReactNode;
  /** This collection's saved filters (`useSavedFilters`): the pins go in the
   *  row left of the quick filters, and the menu opens on the Filter button's
   *  right-click. */
  saved?: SavedFilterCluster;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      useFlexGap
      sx={{
        alignItems: "center",
        flexWrap: "nowrap",
        height: CONTROLS.filterBarHeight,
        minWidth: 0,
        overflow: "hidden",
        "& > *": { flexShrink: 0 },
        // A phone has no width to scroll the
        // chips in — the bar wraps, every chip in view.
        [`html[${TOUCH_ATTR}] &`]: { flexWrap: "wrap", height: "auto", overflow: "visible" },
      }}
    >
      {/* ONE control for both: left-click opens the options, RIGHT-click the
          filters you saved. A filter and the filters
          you kept are the same subject, so the row does not spend a second
          button on it — the hover is what says the gesture is there, since a
          right-click cannot advertise itself. */}
      <Tooltip
        // DESCRIBES rather than names: MUI's default turns a tooltip into the
        // child's `aria-label`, which would rename the button from "Filter"
        // to this whole sentence — for a control that already says what it is,
        // the hover is a description, not its name.
        describeChild
        // ONE WHOLE key per case rather than a head with a spliced tail —
        // the count's parenthesis is part of the sentence, not an append.
        title={
          saved == null
            ? t("filterBar.everyOption")
            : saved.count > 0
              ? t("filterBar.everyOptionSavedCount", { n: saved.count })
              : t("filterBar.everyOptionSaved")
        }
      >
        <Button
          startIcon={<FilterListRounded fontSize="small" />}
          onClick={(e) => setAnchor(e.currentTarget)}
          {...(saved ? rowMenuProps(t("savedFilter.manageTitle"), saved.open) : {})}
        >
          {t("common.filter")}
        </Button>
      </Tooltip>
      {compact && (chips.length > 0 || active) && onClearAll != null && (
        <Button variant="text" onClick={onClearAll}>
          {t("filterBar.clear")}
        </Button>
      )}
      {!compact && saved?.pins}
      {saved?.menu}
      {!compact && quick}
      {!compact && chips.length > 0 && onClearAll != null && (
        <Button variant="text" onClick={onClearAll}>
          {t("filterBar.clearAll")}
        </Button>
      )}
      {!compact && chips.length > 0 && (
        <Stack
          direction="row"
          spacing={CONTROLS.gap.wrap}
          useFlexGap
          sx={{
            alignItems: "center",
            minWidth: 0,
            flexShrink: "1 !important",
            [`html[${TOUCH_ATTR}] &`]: { flexWrap: "wrap", overflowX: "visible" },
            overflowX: "auto",
            overflowY: "hidden",
            "& > *": { flexShrink: 0 },
            // No visible scrollbar: the band is one control tall, and a bar
            // across it reads as chrome rather than as a hint.
            // The chips still scroll — wheel, trackpad, drag,
            // keyboard — they just do not draw a track inside a 30px strip.
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          {chips.map((c) => (
            <Button
              key={c.key}
              endIcon={<CloseRounded fontSize="small" />}
              onClick={c.onClear}
              sx={{ maxWidth: CONTROLS.slots.filterChip }}
            >
              {typeof c.label === "string" ? <TruncatedText text={c.label} /> : c.label}
            </Button>
          ))}
        </Stack>
      )}
      {!compact &&
        (typeof summary === "string" ? (
          // The count is what gives when the
          // row is full — ellipsed, whole on hover — never cut short.
          // `data-end-aligned`: at the row's end by design (`summaryEnd`), as
          // the layout survey is told.
          <Box sx={{ display: "contents" }} data-end-aligned={summaryEnd || undefined}>
            <TruncatedText
              variant="hint"
              text={summary}
              sx={{
                flexShrink: "1 !important",
                minWidth: 0,
                ...(summaryEnd && { ml: "auto !important" }),
              }}
            />
          </Box>
        ) : (
          <Typography variant="hint" sx={summaryEnd ? { ml: "auto !important" } : undefined}>
            {summary}
          </Typography>
        ))}
      <Popover
        open={anchor != null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        // A deep option panel scrolls INSIDE the popover past this height
        // rather than growing past the window (the sectioned champ/gear
        // panels of `src/filters`).
        slotProps={{
          paper: { sx: { maxHeight: CONTROLS.slots.filterPanelMaxH, overflowY: "auto" } },
        }}
      >
        <Stack spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.gap.section }}>
          {children}
        </Stack>
      </Popover>
    </Stack>
  );
}

/**
 * The ONE header for a browsable collection: the
 * roster, the vault, the piece inspector and the picker dialog all name the
 * same kind of thing, so they wear the same rows —
 *
 *   ◆ TITLE ⓘ                                    [view toggles / actions]
 *   [search] [sorts]                             [selection count]
 *   [Filter] [chips…]  n of N pieces             [Collapse all]
 *
 * Rules the primitive enforces, so no call site can drift again:
 *  · A COLLECTION IS NAMED ONCE ON SCREEN. `title` is therefore OPTIONAL and
 *    a full-page collection omits it — the app bar already says "Champions",
 *    and repeating it below was the duplication this rule exists to kill.
 *    Pages pass their ⓘ to the app bar instead
 *    (`usePageTip`); only an EMBEDDED collection — a dialog, a card panel,
 *    anything with no page chrome naming it — passes a title here.
 *  · the TITLE never carries a count — "Champions", not "1600 champions on
 *    this account"; the framing prose lives in `tip`;
 *  · the COUNT is stated once, in the filter row's summary, always with its
 *    noun ("376 of 1600 champions") — `collectionSummary` builds it;
 *  · every voice is a theme token: SectionTitle for the title (the gold caps
 *    idiom the optimizer cards already speak), `hint` for the summary.
 *
 * `toolbar` is the optional middle row (search, sort, view toggle); `filter`
 * is the FilterBar itself, whose summary this component supplies. The header
 * is fixed-size in a flex column — only the scroller below it may grow.
 */
export function CollectionHeader(props: {
  /** Omit on a full-page collection — the app bar is its title. */
  title?: ReactNode;
  tip?: ReactNode;
  /** Right of the title: view toggles, apply buttons, badges. */
  actions?: ReactNode;
  /** The control row between title and filters (search, sorts). */
  toolbar?: ReactNode;
  /** The FilterBar for this collection — render it with `summary={summary}`
   *  from `collectionSummary`, so every screen phrases the count alike. */
  filter?: ReactNode;
}) {
  const narrow = useWindowShape().narrow;
  // Untitled (full-page) headers must not leave a title-height band with a
  // lone control floating at its right edge: with no title, the actions ride
  // along on the first row that HAS content — the toolbar, else the filter
  // row.
  const row = (left: ReactNode, right: ReactNode) => (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.toolbar}
      // ONE LINE, always (twice). It used to wrap,
      // so the champion table's live "{n} selected" — which grows with the
      // count — pushed the view toggles onto a line of their own somewhere
      // past two digits, and the toolbar reflowed while it was being used.
      //
      // The give is on the LEFT: a search box is happy narrower, and the
      // controls on the right are icons that cannot shrink without becoming
      // unreadable. So the left shrinks to its content's floor and the row
      // holds its height whatever is selected.
      sx={{ alignItems: "center", minHeight: CONTROLS.buttonHeight, flexWrap: "nowrap" }}
    >
      <Box
        sx={{
          ...FLEX_TRUNCATES,
          display: "flex",
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
        }}
      >
        {left}
      </Box>
      {right != null && (
        <Stack
          direction="row"
          spacing={CONTROLS.gap.toolbar}
          sx={{ alignItems: "center", flexWrap: "nowrap", flex: "0 0 auto" }}
        >
          {right}
        </Stack>
      )}
    </Stack>
  );
  const title = props.title != null && (
    <SectionTitle>
      {props.title}
      {props.tip != null && <InfoTip tip={props.tip} />}
    </SectionTitle>
  );
  // Where the actions land: beside the title if there is one, otherwise on
  // the toolbar row, otherwise on the filter row.
  const host: "title" | "toolbar" | "filter" =
    props.title != null ? "title" : props.toolbar != null ? "toolbar" : "filter";
  // A narrow window has no room for both on
  // one line — the actions take a row of their own, above, and the rows
  // below wrap instead of cutting their words.
  if (narrow)
    return (
      <Stack spacing={CONTROLS.gap.toolbar} sx={{ flex: "0 0 auto" }}>
        {title}
        {props.actions != null && (
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              flexWrap: "wrap",
              gap: CONTROLS.gap.toolbar,
            }}
          >
            {props.actions}
          </Stack>
        )}
        {props.toolbar}
        {props.filter}
      </Stack>
    );
  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={{ flex: "0 0 auto" }}>
      {host === "title" && row(title, props.actions)}
      {props.toolbar != null &&
        (host === "toolbar" ? row(props.toolbar, props.actions) : props.toolbar)}
      {props.filter != null &&
        (host === "filter" ? row(props.filter, props.actions) : props.filter)}
    </Stack>
  );
}

/** What a surface counts — the plural catalog key ("champions", "pieces"):
 *  the count keys phrase every number with the plural noun, so which word a
 *  count takes is the catalog's to answer, never a suffix rule in code. */
export type CountNoun = I18nKey;

/** The singular of each count noun: "1 row", never "1 rows". */
const NOUN_ONE: Partial<Record<CountNoun, I18nKey>> = {
  "noun.champions": "noun.champion",
  "noun.souls": "noun.soul",
  "noun.pieces": "noun.piece",
  "noun.records": "noun.record",
  "noun.rows": "noun.row",
  "noun.relics": "noun.relic",
  "noun.gemstones": "noun.gemstone",
};

/** The noun a count of `n` takes. */
export const countNoun = (t: TranslateFn, noun: CountNoun, n: number): string =>
  t(n === 1 ? (NOUN_ONE[noun] ?? noun) : noun);

/** A team-GROUP heading's WORDS. The two built-ins are catalog text and
 *  the rest is the user's own name, so this is the one place that decides —
 *  the model returns ids (SSOT #3: a model never carries user-visible text).
 *  An id no group answers for reads as Ungrouped, which is where its teams
 *  actually are. */
export function teamGroupLabel(teams: Teams, groupId: string, t: TranslateFn): string {
  if (groupId === UNNAMED_GROUP) return t("teams.unnamedGroup");
  if (groupId === UNGROUPED_GROUP) return t("teams.ungroupedGroup");
  return teams.groups.find((s) => s.id === groupId)?.name ?? t("teams.ungroupedGroup");
}

/**
 * The ONE count phrasing behind every collection header (see
 * `CollectionHeader`): the noun always rides along, and an unfiltered view
 * says the plain total rather than the tautological "N of N".
 * `groups` appends the accordion's group count where a screen has one, so
 * that line stops being a fourth header row of its own.
 */
export function collectionSummary(args: {
  shown: number;
  total: number;
  /** What is counted — the plural catalog key. */
  noun: CountNoun;
  groups?: number;
  t: TranslateFn;
}): string {
  const { shown, total, groups, t } = args;
  const noun = countNoun(t, args.noun, total);
  const head =
    shown === total
      ? t("collection.all", { total, noun })
      : t("collection.some", { shown, total, noun });
  if (groups == null) return head;
  return t("collection.grouped", { head, groups });
}

/** The ⓘ affordance: explanation prose lives in a tooltip beside the label
 *  it explains — never as inline caption noise.
 *  Anything beyond one plain sentence goes through TipContent. */
export function InfoTip(props: { tip: ReactNode; wide?: boolean }) {
  return (
    <Tooltip
      title={hoverMarks(props.tip)}
      slotProps={props.wide ? { tooltip: { sx: { maxWidth: CONTROLS.tipWideW } } } : undefined}
    >
      <InfoOutlined
        data-testid="info-tip"
        sx={{
          fontSize: CONTROLS.microFont + 4,
          color: "text.secondary",
          verticalAlign: "middle",
          ml: 0.5,
          flexShrink: 0,
        }}
      />
    </Tooltip>
  );
}

/**
 * The ONE not-yet marker: anything designed but not
 * working yet — a planned control, a game capture we don't have, an effect
 * the scoring doesn't fold — wears this small tool glyph and nothing else.
 * The control itself disables; no per-case badges or explanation copy (the
 * backlog carries the why). `bare` drops the tooltip where a parent hover
 * already covers the element.
 */
export function TodoGlyph(props: { bare?: boolean }) {
  const t = useT();
  const glyph = (
    <ConstructionRounded
      sx={{
        fontSize: CONTROLS.microFont + 4,
        color: "text.disabled",
        verticalAlign: "middle",
        flexShrink: 0,
      }}
    />
  );
  return props.bare ? glyph : <Tooltip title={t("common.comingLater")}>{glyph}</Tooltip>;
}

/**
 * Layout for a disabled not-yet control (`Gated`'s body): the inert content
 * with the TodoGlyph BESIDE it in normal flow — never an absolute overlay
 * (the old corner badge slammed the glyph over the control's own label, and
 * anything painted outside a container edge mints a scrollbar). The shrink
 * guards let the pair fit tight rows instead of overflowing them.
 */
export function TodoFrame(props: {
  children: ReactNode;
  /**
   * True when the gated content is a ROW (a FieldRow, or a Stack of them)
   * rather than a single inline control. An inline-flex frame shrinks to its
   * content, which silently re-based a FieldRow's label/control ratio on the
   * shrunken box instead of the card — "DEF destroyed" ellipsed to "DEF
   * destr…" while the ungated row above it sat at full width.
   * Block content stretches instead, so a gated row lines up
   * with its ungated neighbours.
   */
  block?: boolean;
}) {
  return (
    <Box
      sx={{
        display: props.block ? "flex" : "inline-flex",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        maxWidth: "100%",
        minWidth: 0,
        ...(props.block ? { width: "100%" } : null),
      }}
    >
      <Box
        sx={{
          opacity: 0.45,
          pointerEvents: "none",
          userSelect: "none",
          minWidth: 0,
          // The content takes the row; only the glyph keeps its natural size.
          ...(props.block ? { flex: 1 } : null),
        }}
        aria-disabled
      >
        {props.children}
      </Box>
      <TodoGlyph />
    </Box>
  );
}

/**
 * A horizontal 100%-stacked share bar: one colored segment per entry, sized
 * by its fraction of the whole (labels render inside wide-enough segments;
 * tooltips carry the exact share). Always renders at reserved height — an
 * empty share list shows a quiet placeholder so layouts never shift.
 */
export function ShareBar(props: { segments: { label: string; color: string; share: number }[] }) {
  const t = useT();
  const visible = props.segments.filter((s) => s.share > 0);
  // A bar of ONE segment says only "100%", which is what a single weighting
  // already means — it earns its space only once there is a split to read.
  // Below two it goes INVISIBLE rather than absent:
  // the space stays reserved, so weighting a second stat does not shove the
  // panel below it down a row.
  if (visible.length < 2)
    return (
      <Box
        aria-hidden
        sx={{
          height: CONTROLS.shareBar.h,
          maxWidth: CONTROLS.shareBar.maxW,
          visibility: "hidden",
        }}
      />
    );
  return (
    <Box
      sx={{
        display: "flex",
        height: CONTROLS.shareBar.h,
        maxWidth: CONTROLS.shareBar.maxW,
        border: 1,
        borderColor: "divider",
        borderRadius: CONTROLS.microRadius,
        overflow: "hidden",
      }}
    >
      {visible.map((s) => (
        <Tooltip
          key={s.label}
          title={t("shareBar.segment", { label: s.label, percent: Math.round(s.share * 100) })}
        >
          <Box
            sx={{
              width: `${s.share * 100}%`,
              bgcolor: s.color,
              display: "grid",
              placeItems: "center",
              overflow: "hidden",
            }}
          >
            {s.share >= 0.12 && (
              <Typography
                variant="label"
                sx={{
                  fontSize: CONTROLS.microFont,
                  lineHeight: 1,
                  color: INK_ON,
                  whiteSpace: "nowrap",
                  userSelect: "none",
                }}
              >
                {s.label} {Math.round(s.share * 100)}%
              </Typography>
            )}
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}

/** The unit that trails a numeric field's value ("%") — dimmed, so the number
 *  stays the thing you read. An adornment rather than part of the text: the
 *  field itself is a number input and can only hold digits. */
function UnitSuffix({ children }: { children: ReactNode }) {
  return (
    <Typography
      variant="hint"
      // A FIXED slot: an empty unit still holds its width, so rows with a
      // unit and rows without one end at the same x and whatever follows
      // them stays aligned.
      sx={{ width: CONTROLS.bandedSlider.unit, flex: "0 0 auto" }}
    >
      {children}
    </Typography>
  );
}

/**
 * A value slider over a two-tone RANGE TRACK — the glyph-floor idiom: the
 * track shows a "normal" region (0 → `bandMax`) and an "enhanced" region
 * (`bandMax` → `max`, the rarer/higher-tier reach) in a warning tint, so the
 * user sees at a glance where a floor stops being an ordinary glyph. The
 * thumb is the chosen value; a compact editable readout sits to the right
 * (empty = null = untouched). All geometry from CONTROLS.bandedSlider.
 */
export function BandedSlider(props: {
  /** Current value (display units) or null = untouched. */
  value: number | null;
  max: number;
  /** Upper edge of the "normal" band; the rest reads as enhanced. */
  bandMax: number;
  step: number;
  /** Format a value for the slider's own hover label (display units). */
  fmt: (v: number) => string;
  /** The readout edits a NUMBER in display units — these convert to and from
   *  the model's units (percent kinds store fractions, so 6% ⇄ 0.06). */
  toDisplay: (v: number) => number;
  fromDisplay: (n: number) => number;
  /** Step of the readout in DISPLAY units (the slider's `step` is in model
   *  units, and for percent kinds the two differ by ×100). */
  displayStep: number;
  /** Unit shown after the number ("%"), or nothing for flat kinds. */
  unit?: string;
  onChange: (v: number | null) => void;
  disabled?: boolean;
}) {
  const B = CONTROLS.bandedSlider;
  const max = Math.max(props.max, props.step);
  const normalPct = Math.min(100, Math.max(0, (props.bandMax / max) * 100));
  const readout = useTypedDraft(
    props.value == null ? "" : String(props.toDisplay(props.value)),
    (raw) => {
      if (raw === "") return props.onChange(null);
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      // Snap AND clamp: a value is always a whole step within the band, and
      // the browser enforces min/max/step only on the arrows and the wheel —
      // never on what you type.
      const stepped = Math.round(n / props.displayStep) * props.displayStep;
      const clamped = Math.min(Math.max(stepped, 0), props.toDisplay(max));
      props.onChange(props.fromDisplay(clamped));
    },
  );
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
      <Box
        data-banded-track=""
        sx={{ position: "relative", width: B.width, display: "flex", alignItems: "center" }}
      >
        {/* The range track behind the slider: normal region then enhanced.
            Non-interactive — the Slider on top owns the gestures. */}
        <Box
          sx={{
            position: "absolute",
            left: 0,
            right: 0,
            height: B.bandH,
            borderRadius: CONTROLS.microRadius,
            overflow: "hidden",
            display: "flex",
            pointerEvents: "none",
          }}
        >
          <Box sx={{ width: `${normalPct}%`, bgcolor: "action.selected" }} />
          <Box
            sx={{
              width: `${100 - normalPct}%`,
              bgcolor: "rgba(var(--mui-palette-warning-mainChannel) / 0.35)",
            }}
          />
        </Box>
        <Slider
          value={props.value ?? 0}
          min={0}
          max={max}
          step={props.step}
          disabled={props.disabled}
          valueLabelDisplay="auto"
          valueLabelFormat={(v) => props.fmt(v as number)}
          onChange={(_, v) => props.onChange(v as number)}
          sx={{
            // The colored band shows through: keep the slider's own rail
            // transparent, thumb + filled track on top.
            "& .MuiSlider-rail": { opacity: 0, height: B.bandH },
            "& .MuiSlider-track": { border: "none", bgcolor: "transparent" },
          }}
        />
      </Box>
      {/* A real NUMBER field: every value here is a whole step of its kind,
          so the field gets the app's stepper arrows and scroll-wheel for
          free, and the browser enforces min/max/step. The unit follows the
          field as its own label rather than an adornment — a number input
          cannot hold the "%", and inside the field it would land between the
          value and the browser-drawn stepper. */}
      <TextField
        type="number"
        disabled={props.disabled}
        {...readout}
        sx={{ width: B.readout }}
        slotProps={{
          htmlInput: {
            min: 0,
            max: props.toDisplay(max),
            step: props.displayStep,
          },
        }}
      />
      {/* ALWAYS rendered, even for a kind with no unit: the controls that
          follow a row (the `exact` toggle, the reset) line up across every
          row only if the unit occupies the same slot whether or not it has
          text. */}
      <UnitSuffix>{props.unit ?? ""}</UnitSuffix>
    </Stack>
  );
}

/** The status dot (badges, header buttons, filter color cues). */
// ---- color picking --------------------------------------------------------
// Ported from the Sellfile Creator's ColorField so the
// two apps pick a colour the same way: a saturation/value gradient with a hue
// rail (react-colorful), the last few committed colours as one-click swatches,
// and a manual #RRGGBB field for a value someone already has written down.
// Alpha is deliberately NOT offered here — a tag accent is a dot on a dark
// plate, and a translucent one just reads as the wrong colour.

/** localStorage key for the recent-colour swatches (app-wide, not per account
 *  — the row is a picking convenience, not account data). */
const RECENT_COLORS_KEY = "ruestmeister.recentColors";

/** Normalizes a typed value to `#rrggbb`, or null when it isn't a colour. */
function normalizeHex(raw: string): string | null {
  const withHash = raw.startsWith("#") ? raw : `#${raw}`;
  return HEX_COLOR.test(withHash) ? withHash.toLowerCase() : null;
}

/** The recent swatches, newest first (`localList`). */
const recentColors = localList("machine", RECENT_COLORS_KEY, (c) => HEX_COLOR.test(c));

/** Records a committed colour as most-recent (deduped, newest first). */
function addRecentColor(hex: string) {
  recentColors.set(
    [hex, ...recentColors.get().filter((c) => c !== hex)].slice(
      0,
      CONTROLS.colorPicker.swatchCount,
    ),
  );
}

/** The popover body. Remounted per open (the caller keys it on the anchor), so
 *  the draft always starts from the value the picker was opened on. */
function ColorPickerBody(props: {
  initial: string;
  onCommit: (hex: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [color, setColor] = useState(props.initial);
  // The text field holds what was TYPED — partial input while typing is not a
  // colour yet, so it can't live in `color`.
  const [draft, setDraft] = useState(props.initial);
  const recent = useLocalList(recentColors);

  /** The gradient commits live: dragging should recolour the dot as you drag. */
  const fromGradient = (hex: string) => {
    setColor(hex);
    setDraft(hex);
    props.onCommit(hex);
  };

  const fromDraft = (raw: string) => {
    setDraft(raw);
    const hex = normalizeHex(raw);
    if (hex) {
      setColor(hex);
      props.onCommit(hex);
    }
  };

  const pick = (hex: string) => {
    setColor(hex);
    setDraft(hex);
    props.onCommit(hex);
    props.onClose();
  };

  return (
    <Stack
      spacing={CONTROLS.gap.toolbar}
      sx={{ p: CONTROLS.pad.roomy, width: CONTROLS.colorPicker.width }}
    >
      {/* react-colorful's OWN proportions, which is what makes it read as a
          normal colour picker: a tall saturation square over a thick rounded
          hue rail, both with the library's round draggable pointers. Only the
          size and the corner radius are ours — restyling its internals was
          what made this look wrong. */}
      <Box
        sx={{
          "& .react-colorful": {
            width: CONTROLS.fill,
            height: CONTROLS.colorPicker.gradientH,
            gap: 0,
          },
          "& .react-colorful__saturation": {
            borderRadius: `calc(${CONTROLS.badgeRadius} * 8px) calc(${CONTROLS.badgeRadius} * 8px) 0 0`,
            borderBottom: "none",
          },
          "& .react-colorful__last-control": {
            borderRadius: `0 0 calc(${CONTROLS.badgeRadius} * 8px) calc(${CONTROLS.badgeRadius} * 8px)`,
          },
          "& .react-colorful__hue": { height: CONTROLS.colorPicker.hueH },
        }}
      >
        <HexColorPicker color={color} onChange={fromGradient} />
      </Box>

      {recent.length > 0 && (
        <Stack direction="row" spacing={CONTROLS.gap.wrap}>
          {recent.map((c) => (
            <Tooltip key={c} title={c}>
              <Box
                onClick={() => pick(c)}
                sx={{
                  flex: 1,
                  height: CONTROLS.colorPicker.swatchH,
                  borderRadius: CONTROLS.microRadius,
                  bgcolor: c,
                  border: CONTROLS.hairline,
                  borderColor: "divider",
                  cursor: "pointer",
                }}
              />
            </Tooltip>
          ))}
        </Stack>
      )}

      {/* Hex field + a close action, like the SFC picker: the field is
          labelled so the expected format is stated, not guessed at. */}
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        <TextField
          label={t("common.colorPlaceholder")}
          value={draft}
          onChange={(e) => fromDraft(e.target.value)}
          // The picker opens from a Menu, whose typeahead would otherwise eat
          // the hex letters a–f.
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") props.onClose();
          }}
          sx={{ flex: 1 }}
        />
        <Button onClick={props.onClose}>{t("common.close")}</Button>
      </Stack>
    </Stack>
  );
}

/**
 * A colour swatch that opens the picker. `onChange` fires live while dragging;
 * the committed value is what lands in the recent-colour row on close.
 */
export function ColorField(props: { value: string; onChange: (hex: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const committedRef = useRef<string | null>(null);

  const close = () => {
    if (committedRef.current) addRecentColor(committedRef.current);
    committedRef.current = null;
    setAnchor(null);
  };

  return (
    <>
      <Box
        component="span"
        onClick={(e: React.MouseEvent<HTMLElement>) => {
          e.stopPropagation();
          setAnchor(e.currentTarget);
        }}
        sx={{
          width: CONTROLS.dotSize * 2,
          height: CONTROLS.dotSize * 2,
          flex: "0 0 auto",
          borderRadius: CONTROLS.microRadius,
          bgcolor: props.value,
          border: CONTROLS.hairline,
          borderColor: "divider",
          cursor: "pointer",
        }}
      />
      <Popover
        open={anchor != null}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      >
        {anchor != null && (
          <ColorPickerBody
            initial={props.value}
            onCommit={(hex) => {
              committedRef.current = hex;
              props.onChange(hex);
            }}
            onClose={close}
          />
        )}
      </Popover>
    </>
  );
}

/** A rarity's name in the app's language, for a label outside a hook. */
export function RarityName({ rarity }: { rarity: string }) {
  return <>{rarityName(useT(), rarity)}</>;
}

export function ColorDot(props: { color?: string; badgeColor?: BadgeColor }) {
  const bg =
    props.color ??
    (props.badgeColor && props.badgeColor !== "default"
      ? `${props.badgeColor}.main`
      : "text.disabled");
  return (
    <Box
      component="span"
      sx={{
        width: CONTROLS.dotSize,
        height: CONTROLS.dotSize,
        borderRadius: "50%",
        flex: "0 0 auto",
        bgcolor: bg,
      }}
    />
  );
}

/**
 * A champion's tags as ONE line of text: each tag its dot AND its name
 * ("● Arena · ● CB team"), never the dots in a row and then the names.
 * One inline run, so it truncates as one — the card and
 * the hover plate put it on the right of the level line, where it must
 * never take a second line. Nothing with no tags.
 */
export function TagLine({ tags }: { tags: { id: number; color: string; label: string }[] }) {
  // Inside a hover plate the line WRAPS: the plate is
  // where cut text is read whole, so it must not cut its own.
  const inPlate = useInPlate();
  if (tags.length === 0) return null;
  return (
    <MeasuredHover label={tags.map((s) => s.label).join(" · ")}>
      {(ref) => (
        <Typography ref={ref} variant="tint" noWrap={!inPlate} sx={TRUNCATES}>
          {tags.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 ? " · " : ""}
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: CONTROLS.gap.wrap,
                  verticalAlign: "middle",
                }}
              >
                <ColorDot color={s.color} />
                {s.label}
              </Box>
            </Fragment>
          ))}
        </Typography>
      )}
    </MeasuredHover>
  );
}

/**
 * The ONE name field: a text field with the die and the ✕ at its end.
 *
 * Every place a thing gets a name uses it — the name
 * dialog, a tag's row, an enemy's column — so the die rolls words for that
 * KIND of thing everywhere, and the ✕ empties the field for a name of the
 * user's own. Both keep the field's focus, so Enter still commits and
 * typing still replaces. A roll that lands on something special plays its
 * flourish once (`FLOURISH_SX`), never under reduced motion.
 */
export function NameField(props: {
  kind: NameKind;
  value: string;
  onChange: (value: string) => void;
  /** Names already in use, so a roll is never one of them. */
  taken?: readonly string[];
  label?: string;
  /** Read by screen readers where there is no visible label. */
  ariaLabel?: string;
  /** Enter, with the name trimmed; the default is prevented first. */
  onEnter?: (name: string) => void;
  onBlur?: () => void;
  helperText?: ReactNode;
  /** A control in FRONT of the text (the saved filter's glyph picker). */
  lead?: ReactNode;
  autoFocus?: boolean;
  size?: "small" | "medium";
  fullWidth?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** A flourish the caller already rolled (the dialog's opening name). */
  initialFlourish?: NameFlourish | null;
  /** For a narrow cell (an enemy's column): the die and the ✕ show only
   *  while the field has focus, inside the field's own width, so the
   *  column never changes width when they appear. */
  compact?: boolean;
  /** Dead with the die and the ✕ (an edit lock). */
  disabled?: boolean;
  sx?: SxProps<Theme>;
}) {
  const t = useT();
  const ownRef = useRef<HTMLInputElement | null>(null);
  const inputRef = props.inputRef ?? ownRef;
  const [flourish, setFlourish] = useState<NameFlourish | null>(props.initialFlourish ?? null);
  useEffect(() => {
    if (!flourish) return;
    const id = window.setTimeout(() => setFlourish(null), FLOURISH_MS);
    return () => window.clearTimeout(id);
  }, [flourish]);
  const reroll = () => {
    const next = suggestName([...(props.taken ?? []), props.value], props.kind);
    props.onChange(next.name);
    // Off for a frame first, so the same flourish twice in a row plays twice.
    setFlourish(null);
    window.requestAnimationFrame(() => setFlourish(next.flourish));
    // Selected whole, so typing replaces the suggestion outright.
    window.setTimeout(() => inputRef.current?.select(), 0);
  };
  // `onMouseDown` preventDefault keeps the field focused through a click on
  // either adornment; `tabIndex={-1}` keeps Tab on the field → the next control.
  const keepFocus = (e: ReactMouseEvent<HTMLElement>) => e.preventDefault();
  return (
    <TextField
      autoFocus={props.autoFocus}
      // Whole on every entry — the first focus too.
      onFocus={(e) => e.target.select()}
      onBlur={props.onBlur}
      fullWidth={props.fullWidth}
      size={props.size}
      label={props.label}
      value={props.value}
      disabled={props.disabled}
      inputRef={inputRef}
      onChange={(e) => props.onChange(e.target.value)}
      // The default is PREVENTED: committing can unmount the field on this
      // keydown, focus goes back to whatever opened it, and the same key's
      // keypress then activated that control — a menu button reopened its
      // menu over the team it had just saved (Battle screen).
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !props.onEnter) return;
        e.preventDefault();
        props.onEnter(props.value.trim());
      }}
      helperText={props.helperText}
      sx={[
        {
          ...(props.compact && {
            "& .MuiInputAdornment-positionEnd": { display: "none" },
            "&:focus-within .MuiInputAdornment-positionEnd": { display: "flex" },
          }),
          "& .MuiInputBase-root": {
            position: "relative",
            ...(flourish ? FLOURISH_SX[flourish] : {}),
            [REDUCED_MOTION]: { animation: "none", "&::after": { display: "none" } },
          },
        },
        ...(Array.isArray(props.sx) ? props.sx : [props.sx]),
      ]}
      slotProps={{
        htmlInput: { "aria-label": props.ariaLabel },
        input: {
          startAdornment: props.lead && (
            <InputAdornment position="start">{props.lead}</InputAdornment>
          ),
          endAdornment: (
            <InputAdornment position="end">
              <IconLabel label={t("name.suggest")}>
                <IconButton
                  tabIndex={-1}
                  aria-label={t("name.suggest")}
                  disabled={props.disabled}
                  onMouseDown={keepFocus}
                  onClick={reroll}
                >
                  <CasinoRounded fontSize="small" />
                </IconButton>
              </IconLabel>
              <IconLabel label={t("name.clear")}>
                <IconButton
                  tabIndex={-1}
                  aria-label={t("name.clear")}
                  disabled={props.disabled || props.value === ""}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    props.onChange("");
                    inputRef.current?.focus();
                  }}
                >
                  <CloseRounded fontSize="small" />
                </IconButton>
              </IconLabel>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/**
 * The ONE "type a name and confirm" dialog: one field, Cancel and a verb.
 *
 * Every surface that names a thing — a team, a group, a config — used to
 * hand-roll this, and they drifted: one of them forgot `onKeyDown` entirely,
 * so Enter did nothing there while it committed everywhere else. Written once,
 * Enter and the button are the SAME call and cannot disagree, and a
 * blank-or-whitespace name is refused by both.
 *
 * A NEW thing (`initial` empty) opens already named:
 * an empty field is a dead verb and a chore before the thing even exists.
 * The field is `NameField`: the die rerolls the suggestion in the words of
 * `kind`, the ✕ empties it.
 */
export function NameDialog(props: {
  /** Field label — also what names the dialog, so it needs no title. */
  label: string;
  /** What is being named: the die rolls that kind's words. */
  kind: NameKind;
  /** Prefilled value: "" for a new thing (a name is suggested), the current
   *  name for a rename. */
  initial: string;
  /** Names already in use, so a suggestion is never one of them. */
  taken?: readonly string[];
  /** The confirming verb ("Add", "Save") — or one chosen per draft, so a
   *  name already taken can offer "Overwrite" instead. */
  action: string | ((name: string) => string);
  /** A line under the field, per draft — what the thing will hold, or
   *  whose name it is about to take. */
  helper?: (name: string) => ReactNode;
  /** A control in FRONT of the field, per draft — the saved filter's glyph
   *  picker, whose letter fallback follows what is typed. Passed as a
   *  render function rather than an element so the picker sees the draft
   *  without this dialog knowing what a glyph is. */
  lead?: (name: string) => ReactNode;
  /** What else is decided while naming, under the field, per draft: the
   *  saved filter's pin, a config's "keep the results", a team's group (set it here, not in a manager afterwards). */
  extra?: (name: string) => ReactNode;
  /** Why nothing can be kept under any name: shown under the field, and the
   *  confirming button stays off. */
  refusal?: string;
  /** What to say when `onSubmit`'s promise rejects: the dialog then stays
   *  open with this under the field, so the name is not lost. */
  failed?: string;
  /** The trimmed name. Never called with an empty one. With `failed`, a
   *  promise keeps the dialog open until it settles. */
  onSubmit: (name: string) => void | Promise<unknown>;
  onClose: () => void;
}) {
  const t = useT();
  const taken = props.taken ?? [];
  const [first] = useState(() =>
    props.initial === "" ? suggestName(taken, props.kind) : { name: props.initial, flourish: null },
  );
  const [value, setValue] = useState(first.name);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trimmed = value.trim();
  const [failed, setFailed] = useState(false);
  // A save on its way: a second press or Enter would send it twice.
  const [busy, setBusy] = useState(false);
  const blocked = trimmed === "" || props.refusal != null || busy;
  const commit = () => {
    if (blocked) return;
    setFailed(false);
    const done = props.onSubmit(trimmed);
    // Only a dialog that can say what failed waits: a caller without
    // `failed` closes at once, whatever its handler returns.
    if (done == null || props.failed == null) {
      props.onClose();
      return;
    }
    setBusy(true);
    done.then(props.onClose, () => {
      setBusy(false);
      setFailed(true);
    });
  };
  const problem = props.refusal ?? (failed ? props.failed : undefined);
  return (
    <Dialog
      open
      onClose={props.onClose}
      maxWidth="xs"
      fullWidth
      // The field is focused with its name SELECTED once the dialog is open:
      // `autoFocus` alone lost to the dialog's own
      // focus on opening, and a suggested name is there to be typed over.
      // Only when the field lost that focus: when it kept it, the user may
      // already be typing, and selecting again here would make the next key
      // replace what they typed (the focus handler selects anyway).
      slotProps={{
        transition: {
          onEntered: () => {
            const input = inputRef.current;
            if (input != null && document.activeElement !== input) input.focus();
          },
        },
      }}
    >
      <DialogContent>
        <Stack spacing={CONTROLS.gap.section}>
          <NameField
            kind={props.kind}
            autoFocus
            fullWidth
            label={props.label}
            value={value}
            // A new draft is a new try: the last failure no longer speaks for it.
            onChange={(v) => {
              setValue(v);
              setFailed(false);
            }}
            taken={taken}
            inputRef={inputRef}
            initialFlourish={first.flourish}
            onEnter={commit}
            helperText={
              problem != null ? (
                <Box component="span" sx={{ color: "error.main" }}>
                  {problem}
                </Box>
              ) : (
                props.helper?.(trimmed)
              )
            }
            lead={props.lead?.(trimmed)}
            // The label floats above the field's top edge: room for it.
            sx={{ mt: CONTROLS.dialog.bodyTop }}
          />
          {props.extra?.(trimmed)}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" disabled={blocked} onClick={commit}>
          {typeof props.action === "function" ? props.action(trimmed) : props.action}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** sx of a menu item's leading color-dot slot — `tagMenuItems`' geometry,
 *  shared so the preset menu items sit on the same grid. A plain box, never
 *  a `ListItemIcon`: inside a `MenuItem`, MUI's own rule gives that 36px and
 *  outranks this, which left a hole between the dot and the name. */
export const MENU_DOT_ICON = { display: "flex", flexShrink: 0, mr: 1 } as const;

/** A menu row's dimmed trailing note — a count, a "3 filtered out". Shared
 *  so a checkable row and a plain verb row in the SAME menu wear the same
 *  note; nothing else may hand-roll it. */
export function MenuHint(props: { children: ReactNode }) {
  return (
    <Typography variant="hint" sx={{ pl: CONTROLS.gap.toolbar }}>
      {props.children}
    </Typography>
  );
}

/**
 * ONE checkable, colour-dotted menu row: the group tag menu's item and the
 * champ table's select-by-preset/group rows are the same gesture (tick a
 * named set; the menu stays open so several combine), so they share the
 * grid, the checkbox and the dimmed trailing note. Returned as a MenuItem
 * ELEMENT, not a wrapper component — MUI Menu manages focus on its direct
 * children — which is why `key` is passed in.
 */
export function checkMenuItem(opts: {
  key: string | number;
  checked: boolean;
  /** Some but not all — the box shows the dash; a click still means
   *  "the next state is `!checked`", which the caller decides. */
  indeterminate?: boolean;
  color?: string;
  /** The portraits that ARE this row's identity, where it has any — a team
   *  is recognised by its champions. Drawn in the
   *  SAME track the pick row keeps its faces in (`FACE_SLOT`), so a team
   *  ticked here and a team picked there line up. A tag has none. */
  faces?: ReactNode;
  label: ReactNode;
  /** Trailing dimmed note — a member count. */
  hint?: ReactNode;
  /** A trailing control of the row's own (a per-row verb). It must stop
   *  its click's propagation, or the row toggles too. */
  action?: ReactNode;
  disabled?: boolean;
  /** Receives the NEXT checked state, and whether Ctrl/⌘ was held — the
   *  "all of them" gesture (`docs/ui-rules.md`), for a caller that offers it. */
  onToggle: (checked: boolean, all: boolean) => void;
}): ReactNode {
  return (
    <MenuItem
      key={opts.key}
      dense
      disabled={opts.disabled}
      onClick={(e) => opts.onToggle(!opts.checked, e.ctrlKey || e.metaKey)}
    >
      <Checkbox
        checked={opts.checked}
        indeterminate={opts.indeterminate === true}
        sx={{ mr: 1, p: 0 }}
      />
      {opts.faces != null && <ListItemIcon sx={FACE_SLOT}>{opts.faces}</ListItemIcon>}
      <Box sx={MENU_DOT_ICON}>
        <ColorDot color={opts.color} />
      </Box>
      <ListItemText>{opts.label}</ListItemText>
      {opts.hint != null && <MenuHint>{opts.hint}</MenuHint>}
      {opts.action}
    </MenuItem>
  );
}

// ---- selecting over a collection ------------------------------------------
// The champion table and the gear grid select the SAME way:
// all / invert / clear as header buttons, plus a checklist menu
// that repeats those verbs and then lists the named sets a tick selects.
// Both surfaces render the pieces below, so both live here — a verb renamed
// or an icon changed lands on both screens at once, which is the whole point
// of one shared vocabulary.

/** One named set a menu tick selects: a team, a tag — anything with
 *  a label, a colour and the member ids that are actually IN the list. */
export type NamedSet = {
  key: string;
  label: string;
  color?: string;
  /** Members present in the host list; an empty set makes the row inert. */
  ids: number[];
};

/** What a collection hands its selection controls — the verbs plus the two
 *  counts that decide when each goes inert. ONE shape, so a host cannot wire
 *  the champion table's buttons to different state than the gear grid's. */
export type SelectionVerbs = {
  /** Items the filter shows (what "all" and "invert" act over). */
  shown: number;
  /** Items currently selected. */
  selected: number;
  /** Ticks the filter hides, which "clear" takes off too: a hidden tick
   *  alone must still be clearable (it holds a whole-list verb such as
   *  Upgrade back). */
  hidden?: number;
  /** Every shown item is already selected — "all" has nothing left to do. */
  allSelected: boolean;
  selectAll: () => void;
  invert: () => void;
  clear: () => void;
  /** Opens the "select by …" menu, anchored on the button pressed. */
  openSelectMenu: (anchor: HTMLElement) => void;
  /** ONE item at a time, and WHY (the hover on the disabled whole-list
   *  verbs) — the list is following an outside pick, so "all" and "invert"
   *  have no meaning. The reason is the host's: this row serves every
   *  collection, and knows nothing about who is doing the picking. */
  single?: string;
};

/**
 * The selection verbs as a header's row of buttons. Always in place, disabled
 * when they have nothing to do — the row must not shift as the selection
 * comes and goes. Each hover names the key that does the same with the list
 * focused.
 *
 * `nouns` is the plural catalog key for what is being selected. `byLabel`
 * names the checklist button, which differs per surface because a name that
 * matches two controls names neither (the nav's own "Champions" item).
 */
export function SelectionActions({
  verbs,
  nouns,
  byLabel,
  byDetail,
  only,
  allAndInvertOnly = false,
  fold = false,
}: {
  verbs: SelectionVerbs;
  nouns: I18nKey;
  byLabel: string;
  byDetail: string;
  /** The Selected only toggle, drawn after the selection verbs — one more
   *  way of dealing with the selection. A node, not
   *  the hook: the toggle lives in `selectedOnly.tsx`, which builds on this
   *  module. */
  only?: ReactNode;
  /** Only all / invert / clear: the select-by button and `only` keep their
   *  place, hidden, so the row does not shift. */
  allAndInvertOnly?: boolean;
  /** The verbs go behind one ⋯ (a narrow
   *  toolbar); `only` stays on the row. */
  fold?: boolean;
}) {
  const t = useT();
  const [foldAt, setFoldAt] = useState<MenuAt | null>(null);
  // Single mode: the whole-list verbs are inert, and the hover says why
  // instead of the key that would otherwise do the same.
  const single = verbs.single ?? null;
  if (fold) {
    const run = (f: () => void) => () => {
      setFoldAt(null);
      f();
    };
    return (
      <Stack direction="row" sx={{ alignItems: "center" }}>
        {!allAndInvertOnly && only}
        <MoreButton onOpen={setFoldAt} />
        <RowMenu
          at={foldAt}
          onClose={() => setFoldAt(null)}
          act={[
            <MenuRow
              key="all"
              icon={<MenuIcon of="selectAll" />}
              label={t("common.selectAll")}
              detail={single ?? undefined}
              disabled={verbs.allSelected || single != null}
              onClick={run(verbs.selectAll)}
            />,
            <MenuRow
              key="invert"
              icon={<MenuIcon of="invertSelection" />}
              label={t("common.invertSelection")}
              detail={single ?? undefined}
              disabled={verbs.shown === 0 || single != null}
              onClick={run(verbs.invert)}
            />,
            <MenuRow
              key="clear"
              icon={<MenuIcon of="clearSelection" />}
              label={t("common.clearSelection")}
              disabled={verbs.selected + (verbs.hidden ?? 0) === 0}
              onClick={run(verbs.clear)}
            />,
            ...(allAndInvertOnly
              ? []
              : [
                  <MenuRow
                    key="by"
                    icon={<MenuIcon of="selectByName" />}
                    label={byLabel}
                    detail={single ?? undefined}
                    disabled={single != null}
                    onClick={(e) => {
                      setFoldAt(null);
                      verbs.openSelectMenu(e.currentTarget);
                    }}
                  />,
                ]),
          ]}
        />
      </Stack>
    );
  }
  return (
    <Stack direction="row" sx={{ alignItems: "center" }}>
      <IconLabel
        label={t("common.selectAll")}
        detail={single ?? t("select.allDetail", { nouns: t(nouns) })}
      >
        <IconButton
          aria-label={t("common.selectAll")}
          disabled={verbs.allSelected || single != null}
          onClick={verbs.selectAll}
        >
          <SelectAllRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      <IconLabel label={t("common.invertSelection")} detail={single ?? t("select.invertDetail")}>
        <IconButton
          aria-label={t("common.invertSelection")}
          disabled={verbs.shown === 0 || single != null}
          onClick={verbs.invert}
        >
          <ContrastRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      <IconLabel
        label={t("common.clearSelection")}
        detail={
          verbs.hidden
            ? t("select.clearHiddenDetail", { count: verbs.hidden })
            : t("select.clearDetail")
        }
      >
        <IconButton
          aria-label={t("common.clearSelection")}
          disabled={verbs.selected + (verbs.hidden ?? 0) === 0}
          onClick={verbs.clear}
        >
          <DeselectRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      {/* Select by NAME: a saved set is a group of items, and picking that
          group is one tick here instead of hunting its members down a long
          list. The same menu carries all / invert / clear. */}
      <Stack
        direction="row"
        sx={{ alignItems: "center", visibility: allAndInvertOnly ? "hidden" : undefined }}
        aria-hidden={allAndInvertOnly || undefined}
      >
        <IconLabel label={byLabel} detail={single ?? byDetail}>
          <IconButton
            aria-label={byLabel}
            disabled={single != null || allAndInvertOnly}
            onClick={(e) => verbs.openSelectMenu(e.currentTarget)}
          >
            <ChecklistRounded fontSize="small" />
          </IconButton>
        </IconLabel>
        {only}
      </Stack>
    </Stack>
  );
}

/**
 * The one-line status band under a card — what happened to THIS item, in a
 * fixed-height box so nothing reflows as a walk lands (the gear grid's footer
 * rule). `color` is the text's; the border follows it unless `border` says
 * otherwise; `live` marks the item in flight in the app's "this, now" mark.
 * Shared by the equip plan's member cards and the upgrade run's piece cards,
 * so the two walks read alike.
 */
export function StatusBand({
  height,
  color,
  border = color,
  live = false,
  label,
  children,
}: {
  height: number | string;
  color: string;
  border?: string;
  live?: boolean;
  /** The band's words as plain text — unrolled on hover when they are cut. */
  label: string;
  children: ReactNode;
}) {
  return (
    <Stack
      sx={{
        height,
        justifyContent: "center",
        alignItems: "center",
        px: CONTROLS.gap.wrap,
        border: CONTROLS.hairline,
        borderColor: live ? "primary.main" : border,
        borderRadius: CONTROLS.badgeRadius,
        overflow: "hidden",
        ...(live && { bgcolor: "action.selected" }),
      }}
    >
      {/* maxWidth: a centred flex item never shrinks, so without it a long
          line spilled out of BOTH sides instead of ellipsing. */}
      <MeasuredHover label={label}>
        {(ref) => (
          <Typography
            ref={ref}
            variant="hint"
            noWrap
            sx={{ maxWidth: "100%", color: live ? "primary.main" : color }}
          >
            {children}
          </Typography>
        )}
      </MeasuredHover>
    </Stack>
  );
}

/**
 * The "select by team or tag" menu: the named sets under their section
 * headings, a filter over them once there are many, and the selection's
 * count with Clear at the foot. Select all and invert are NOT here — the
 * toolbar beside the button already has them (expert review: the
 * same verb in two places reads as two different things).
 *
 * A set's box is ticked when every member is selected, dashed when some
 * are; a click completes the set (or, when complete, takes it out), the
 * row's deselect button takes it out from any state
 * (deselecting by set must be direct, not "complete it, then untick").
 * Ctrl-click gives every set of its section the same new state. The menu
 * stays open so a selection is built from several sets — which is why each
 * row's "picked/size" answers the click.
 */
export function SelectByMenu(props: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  verbs: SelectionVerbs;
  /** Sets under their headings, in display order. Sections with no sets
   *  are dropped; with none left, `emptyLabel` stands in. */
  sections: { heading: string; sets: NamedSet[] }[];
  emptyLabel: string;
  /** Selected right now — decides each row's tick, dash and count. */
  isSelected: (id: number) => boolean;
  /** Adds every id to the selection, or takes them out. */
  onSet: (ids: number[], add: boolean) => void;
  /** Ids the filter hides, per set, for the count's hover. Omit where a
   *  surface only ever offers members it already shows. */
  hiddenCount?: (set: NamedSet) => number;
  /** Whether a MEMBER matches the folded filter text — a team is found by
   *  one of its champions, not only by its name. */
  memberHit?: (id: number, needle: string) => boolean;
}) {
  const t = useT();
  const fold = useFold();
  const [query, setQuery] = useState("");
  const open = props.anchorEl != null;
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setQuery("");
  }
  const needle = fold(query.trim());
  const hit = (s: NamedSet) =>
    needle === "" ||
    fold(s.label).includes(needle) ||
    (props.memberHit != null && s.ids.some((id) => props.memberHit!(id, needle)));
  const sections = props.sections.filter((s) => s.sets.length > 0);
  const total = sections.reduce((n, s) => n + s.sets.length, 0);
  // A section whose heading matches (a team group's name) shows whole.
  const shown = sections
    .map((s) =>
      needle !== "" && fold(s.heading).includes(needle) ? s : { ...s, sets: s.sets.filter(hit) },
    )
    .filter((s) => s.sets.length > 0);
  const row = (s: NamedSet, section: NamedSet[]) => {
    const hidden = props.hiddenCount?.(s) ?? 0;
    const picked = s.ids.filter(props.isSelected).length;
    const all = s.ids.length > 0 && picked === s.ids.length;
    const count = (
      <Box
        component="span"
        sx={{
          display: "inline-block",
          minWidth: CONTROLS.slots.pickCount,
          textAlign: "right",
          ...TABULAR,
          color: picked === 0 ? "text.disabled" : undefined,
        }}
      >
        {t("select.pickedOf", { picked, n: s.ids.length })}
      </Box>
    );
    return checkMenuItem({
      key: s.key,
      checked: all,
      indeterminate: picked > 0 && !all,
      disabled: s.ids.length === 0,
      color: s.color,
      label: s.label,
      hint:
        hidden > 0 ? (
          <Explainer wrap tip={t("select.hiddenMembers", { n: s.ids.length, hidden })}>
            {count}
          </Explainer>
        ) : (
          count
        ),
      onToggle: (add, every) =>
        props.onSet(every ? [...new Set(section.flatMap((x) => x.ids))] : s.ids, add),
      action: (
        // Kept in place while there is nothing to take out, so the counts
        // stay in one column; hidden rather than disabled, since a dimmed
        // minus beside a count reads as a dash.
        <Box component="span" sx={{ visibility: picked === 0 ? "hidden" : undefined }}>
          <IconLabel label={t("common.deselectThese")} placement="right">
            <IconButton
              aria-label={t("select.deselectThese", { label: s.label })}
              disabled={picked === 0}
              onClick={(e) => {
                e.stopPropagation();
                props.onSet(s.ids, false);
              }}
            >
              <DeselectRounded fontSize="small" />
            </IconButton>
          </IconLabel>
        </Box>
      ),
    });
  };
  const rows: ReactNode[] = [];
  shown.forEach((s, i) => {
    if (i > 0) rows.push(<Divider key={`div:${s.heading}`} />);
    rows.push(
      <ListSubheader key={`head:${s.heading}`} disableSticky>
        {t("select.headingCount", { heading: s.heading, n: s.sets.length })}
      </ListSubheader>,
    );
    rows.push(...s.sets.map((x) => row(x, s.sets)));
  });
  const selected = props.verbs.selected + (props.verbs.hidden ?? 0);
  return (
    <PickMenu
      anchorEl={props.anchorEl}
      open={open}
      onClose={props.onClose}
      width={CONTROLS.slots.selectByMenu}
      rowCount={total}
      filter={{
        value: query,
        onChange: setQuery,
        placeholder: t("select.filterSets"),
        noMatch: total > 0 && shown.length === 0,
      }}
      empty={{ title: props.emptyLabel }}
      footer={
        <MenuRow
          icon={<MenuIcon of="clearSelection" />}
          label={t("common.clearSelection")}
          reads
          disabled={selected === 0}
          trailing={<MenuHint>{selected}</MenuHint>}
          onClick={props.verbs.clear}
        />
      }
    >
      {rows}
    </PickMenu>
  );
}

/**
 * The ONE tag menu body, returned as a MenuItem ARRAY (never a fragment —
 * MUI Menu manages focus on direct children). The champ table mounts it with
 * bulk-selection semantics, the optimizer's result cards with single-champion
 * semantics, the gear grid over its selected pieces — same vocabulary, one
 * renderer.
 *
 * It TAGS, and only tags, and it lists the VISIBLE tags — hiding a tag
 * takes it off this menu too. "Hidden" is what keeps
 * this list short, so a hidden tag appears in exactly one place: the edit
 * dialog, which is also where it comes back.
 */
export function tagMenuItems(opts: {
  /** The account's tags — labels, colours and the hidden flags. */
  tags: Tags;
  /** Checked state of one tag's item. */
  isTagged: (tag: number) => boolean;
  /** Toggle handler; the menu stays open so several tags can be pressed. */
  onToggle: (tag: number, add: boolean) => void;
}): ReactNode[] {
  return visibleTags(opts.tags).map((s) =>
    checkMenuItem({
      key: s.id,
      checked: opts.isTagged(s.id),
      color: s.color,
      label: s.label,
      onToggle: (add) => opts.onToggle(s.id, add),
    }),
  );
}

/**
 * The two verbs under every tag menu's tags: Clear tags (`useClearTags`, in
 * red: it asks first) and Edit tags… (`EditTagsDialog`). An array, for the
 * same reason `tagMenuItems` is one.
 */
export function tagVerbRows(opts: {
  t: TranslateFn;
  onClear: () => void;
  onEdit: () => void;
}): ReactNode[] {
  return [
    <MenuRow
      key="clear-tags"
      destructive
      icon={<MenuIcon of="clearTags" />}
      label={opts.t("tags.clear")}
      onClick={opts.onClear}
    />,
    <MenuRow
      key="edit-tags"
      icon={<MenuIcon of="editTags" />}
      label={opts.t("tags.edit")}
      onClick={opts.onEdit}
    />,
  ];
}

/**
 * Lifts every tag off `ids` — ASKING FIRST ("more or
 * less like deleting something"). Tags are hand-placed, sell vetoes hang off
 * them, and nothing on screen says afterwards what was lifted. Every tag
 * menu's Clear tags row calls this and is drawn `destructive`.
 */
export function useClearTags(tags: Tags, onSaveTags: (next: Tags) => void) {
  const confirm = useConfirm();
  const t = useT();
  return async (subject: TagSubject, ids: readonly (number | string)[]) => {
    if (ids.length === 0) return;
    const ok = await confirm({
      title: t(subject === "gear" ? "tags.clearPiecesTitle" : "tags.clearChampionsTitle", {
        count: ids.length,
      }),
      detail: t("tags.clearDetail"),
      action: t("tags.clearAction"),
    });
    if (ok) onSaveTags(withoutTags(tags, subject, ids));
  };
}

/**
 * ONE "Tag" button for a build: a menu offering the two tag subjects — the
 * champions it is for, and the gear it names. The optimizer's Pieces card
 * and the equip dialog (one champion or a whole team) both carry it.
 * They stay SEPARATE verbs ("this is the set I mean to
 * build" and "this champion is done" are different intents); the one button
 * only re-homes them so the card's badge stops wrapping.
 * Each subject opens the account's tag menu (`tagMenuItems`)
 * as a submenu with the clear/edit verbs; a tag is ON when every id carries
 * it, the gear grid's rule for a multi-piece selection. A subject with
 * nothing to tag stays visible, disabled, and says why on hover (the anchor
 * span catches the hover a disabled item swallows).
 */
export function TagButton({
  tags,
  champIds,
  pieceIds,
  gearNone,
  disabled = false,
  onSaveTags,
}: {
  tags: Tags;
  champIds: number[];
  pieceIds: number[];
  /** Why the gear subject is off when `pieceIds` is empty. */
  gearNone: string;
  disabled?: boolean;
  onSaveTags: (tags: Tags) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [sub, setSub] = useState<{
    el: HTMLElement;
    subject: TagSubject;
    ids: number[];
  } | null>(null);
  const [editing, setEditing] = useState(false);
  const clearTagsOf = useClearTags(tags, onSaveTags);
  const t = useT();
  const subjects: {
    subject: TagSubject;
    label: string;
    icon: ReactNode;
    ids: number[];
    reason: string;
  }[] = [
    {
      subject: "champions",
      label: t("build.tagChampion"),
      icon: <MenuIcon of="champion" />,
      ids: champIds,
      reason: t("build.tagChampionNone"),
    },
    {
      subject: "gear",
      label: t("build.tagGear"),
      icon: <MenuIcon of="gear" />,
      ids: pieceIds,
      reason: gearNone,
    },
  ];
  const close = () => {
    setSub(null);
    setAnchor(null);
  };
  return (
    <>
      <Button
        disabled={disabled}
        endIcon={<ArrowDropDownRounded />}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        {t("build.tag")}
      </Button>
      <Menu open={anchor != null} anchorEl={anchor} onClose={close}>
        {subjects.map((s) => (
          <Explainer key={s.subject} wrap tip={s.ids.length === 0 ? s.reason : undefined}>
            <MenuRow
              dense
              disabled={s.ids.length === 0}
              onClick={(e) => setSub({ el: e.currentTarget, subject: s.subject, ids: s.ids })}
              icon={s.icon}
              label={s.label}
              trailing={<SubmenuMark />}
            />
          </Explainer>
        ))}
      </Menu>
      <Menu
        open={sub != null}
        anchorEl={sub?.el}
        onClose={() => setSub(null)}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {sub != null &&
          tagMenuItems({
            tags,
            isTagged: (g) => allTagged(tags, sub.subject, sub.ids, g),
            onToggle: (g, add) => onSaveTags(withTag(tags, sub.subject, sub.ids, g, add)),
          })}
        <Divider />
        {tagVerbRows({
          t,
          onClear: () => {
            if (sub) void clearTagsOf(sub.subject, sub.ids);
            close();
          },
          onEdit: () => {
            close();
            setEditing(true);
          },
        })}
      </Menu>
      {editing && (
        <EditTagsDialog tags={tags} onChange={onSaveTags} onClose={() => setEditing(false)} />
      )}
    </>
  );
}

/**
 * The tags a subject carries, as marks: one colour dot per tag, the
 * name on hover — no text. The ONE renderer for a
 * tagged thing's marks: the roster row draws them in a row, the gear card
 * down its rail. Nothing renders for an untagged subject, so hosts reserve
 * the space themselves where layout must not shift.
 */
const MARK_SX = { display: "inline-flex", flexShrink: 0 } as const;

export function TagMarks({
  tags,
  direction = "row",
}: {
  tags: readonly Tag[];
  direction?: "row" | "column";
}) {
  if (tags.length === 0) return null;
  return (
    <Stack
      direction={direction}
      spacing={CONTROLS.gap.wrap}
      sx={{ alignItems: "center", overflow: "hidden", flexShrink: 0 }}
    >
      {tags.map((s) => (
        <IconLabel key={s.id} label={s.label}>
          {/* An image to assistive tech, named for the tag — the dot alone
              says nothing without its hover. */}
          <Box component="span" role="img" aria-label={plainName(s.label)} sx={MARK_SX}>
            <ColorDot color={s.color} />
          </Box>
        </IconLabel>
      ))}
    </Stack>
  );
}

/**
 * THE tag editor: every tag —
 * hidden included — with its name, its colour, a show/hide toggle and a
 * delete; and a way to add one. One dialog, reached from the roster and gear
 * context menus and from Settings, so the tagging menus stay tagging menus.
 * Deleting is a big removal, so it asks first (the one confirm dialog).
 */
export function EditTagsDialog(props: {
  tags: Tags;
  onChange: (tags: Tags) => void;
  onClose: () => void;
}) {
  const { tags } = props;
  const t = useT();
  const confirm = useConfirm();
  // The tag just added — its name field takes focus so the next thing the
  // user does is name it.
  const [fresh, setFresh] = useState<number | null>(null);

  const add = () => {
    // A rolled tag name, never "Tag 4": the die and
    // the ✕ in the row's field change it.
    const next = addTag(
      tags,
      suggestName(
        tags.list.map((x) => x.label),
        "tag",
      ).name,
    );
    setFresh(next.list[next.list.length - 1].id);
    props.onChange(next);
  };
  const remove = async (s: Tag) => {
    const champions = tagCount(tags, "champions", s.id);
    const gear = tagCount(tags, "gear", s.id);
    const carried = [
      champions > 0 ? t("tags.carriedChampions", { count: champions }) : null,
      gear > 0 ? t("tags.carriedPieces", { count: gear }) : null,
    ].filter((x): x is string => x != null);
    const auto = tags.autoTag.tag === s.id && tags.autoTag.topN > 0;
    const detail = [
      carried.length > 0
        ? t("tags.comesOff", { carried: carried.join(t("tags.carriedJoin")) })
        : t("tags.nothingCarries"),
      auto ? t("tags.wasAutoTag") : null,
    ]
      .filter((x): x is string => x != null)
      .join(" ");
    if (
      await confirm({
        title: t("tags.deleteTitle", { label: markName(s.label) }),
        detail,
        action: t("common.delete"),
      })
    )
      props.onChange(deleteTag(tags, s.id));
  };

  return (
    <Dialog open onClose={props.onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        {t("tags.title")}
        <InfoTip tip={<TipContent lead={t("tags.all")} points={[t("tags.eyeHides")]} />} />
      </DialogTitle>
      <DialogContent>
        <Stack spacing={CONTROLS.gap.wrap} sx={{ mt: CONTROLS.dialog.bodyTop }}>
          {tags.list.map((s) => (
            <Stack
              key={s.id}
              direction="row"
              spacing={CONTROLS.gap.toolbar}
              sx={{ alignItems: "center" }}
            >
              <ColorField
                value={s.color}
                onChange={(hex) => props.onChange(updateTag(tags, s.id, { color: hex }))}
              />
              <NameField
                kind="tag"
                fullWidth
                ariaLabel={t("tags.nameField")}
                value={s.label}
                taken={tags.list.filter((x) => x.id !== s.id).map((x) => x.label)}
                autoFocus={fresh === s.id}
                onChange={(label) => props.onChange(updateTag(tags, s.id, { label }))}
                sx={s.hidden ? { opacity: CONTROLS.hiddenRowOpacity } : undefined}
              />
              <Tooltip title={s.hidden ? t("tags.show") : t("tags.hide")}>
                <IconButton
                  aria-label={
                    s.hidden
                      ? t("tags.showNamed", { label: s.label })
                      : t("tags.hideNamed", { label: s.label })
                  }
                  onClick={() => props.onChange(updateTag(tags, s.id, { hidden: !s.hidden }))}
                >
                  {s.hidden ? (
                    <VisibilityOffRounded fontSize="small" />
                  ) : (
                    <VisibilityRounded fontSize="small" />
                  )}
                </IconButton>
              </Tooltip>
              {/* The app's own Food marks stay (`Tags.marks`): their bin is
                  dead in place, saying why. */}
              <MaybeIconLabel
                label={t("tags.deleteThis")}
                detail={isMarkTag(tags, s.id) ? t("tags.markStays") : undefined}
              >
                <IconButton
                  aria-label={t("tags.deleteNamed", { label: s.label })}
                  color="error"
                  disabled={isMarkTag(tags, s.id)}
                  onClick={() => void remove(s)}
                >
                  {/* A bin, not an ✕: the name field beside it has its own ✕
                      that only clears the text. */}
                  <BinIcon fontSize="small" />
                </IconButton>
              </MaybeIconLabel>
            </Stack>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={add}>{t("tags.add")}</Button>
        <Button onClick={props.onClose}>{t("common.done")}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The app's free-text SEARCH box — every "Search name…", "Filter teams…",
 * "Find on bench…" field is this one component.
 *
 * It exists for the clear button: a search that can
 * only be emptied by selecting the text and deleting it makes a filtered
 * screen feel stuck, and the affordance was missing from every one of these
 * fields because each spelled its own `TextField`. The button appears ONLY
 * with text in the box, so an empty field keeps its full width and the
 * toolbar never shifts as you type.
 *
 * `sx`/`fullWidth` pass through for the call sites that size their own slot.
 */
export function SearchField(props: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** Focus on mount — for a field that IS the reason its panel opened. */
  autoFocus?: boolean;
  fullWidth?: boolean;
  sx?: object;
  /** Extra key handling (a menu's typeahead, an Enter that picks the only
   *  hit). Escape is handled here first and clears the box. */
  onKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const t = useT();
  return (
    <TextField
      autoFocus={props.autoFocus}
      fullWidth={props.fullWidth}
      inputRef={props.inputRef}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={(e) => {
        // Escape empties the box rather than closing the panel around it —
        // the same reach the clear button offers, without leaving the keys.
        if (e.key === "Escape" && props.value !== "") {
          e.stopPropagation();
          props.onChange("");
          return;
        }
        props.onKeyDown?.(e);
      }}
      sx={props.sx}
      slotProps={{
        input: {
          endAdornment:
            props.value === "" ? undefined : (
              <InputAdornment position="end">
                <IconLabel label={t("common.clearTheSearch")}>
                  <IconButton
                    aria-label={t("common.clearTheSearch")}
                    edge="end"
                    onClick={() => props.onChange("")}
                  >
                    <CloseRounded fontSize="small" />
                  </IconButton>
                </IconLabel>
              </InputAdornment>
            ),
        },
      }}
    />
  );
}

/**
 * The HEAD of a popout that opens with a filter (a pick list, a choice
 * chip's list, the condition palette, the effect catalogue): the field with
 * the popout's own padding (`pad.box`) on all four sides, so it stands as
 * far from the top as from the sides and the first row. PINNED (sticky, on
 * the paper's solid background, over the rows), so a long list scrolls under
 * it. The padding is INSIDE the sticky box and sticks with it; a gap outside
 * it (a list's own top padding) is what scrolls away and makes it drift.
 * `trailing` is one control on the field's line (`PickMenu`'s `filter`).
 */
export function PopoutSearch({
  trailing,
  ...field
}: Omit<Parameters<typeof SearchField>[0], "fullWidth"> & { trailing?: ReactNode }) {
  return (
    <Box
      {...{ [PICK_FILTER_BOX]: "" }}
      sx={{
        p: CONTROLS.pad.box,
        position: "sticky",
        top: 0,
        zIndex: 1,
        bgcolor: "background.paper",
      }}
    >
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        <SearchField {...field} fullWidth />
        {trailing}
      </Stack>
    </Box>
  );
}

/** The app bar is short of room, so its pills
 *  show a dot and a picture, their words in their hovers. */
export const PillsCompactContext = createContext(false);

/**
 * A picture that opens a small panel — what a
 * narrow frame folds away (the rail's resources and Mirror, a phone's
 * status). Its name in the hover, the panel under a press (a tap on a phone).
 * `navRow`: drawn as a nav rail row; else a toolbar's framed glyph.
 */
export function IconPopover(props: {
  label: string;
  detail?: ReactNode;
  icon: ReactNode;
  children: ReactNode;
  navRow?: boolean;
  /** Hidden in place: the room is held, nothing under it moves. */
  hidden?: boolean;
  /** The panel's side of the anchor. */
  side?: "right" | "below";
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const right = props.side === "right";
  return (
    <>
      <IconLabel
        label={props.label}
        detail={props.detail}
        placement={right ? "right" : "bottom"}
        fullWidth={props.navRow}
      >
        {props.navRow ? (
          <ListItemButton
            aria-label={plainName(props.label)}
            aria-haspopup="dialog"
            onClick={(e) => setAt(e.currentTarget)}
            sx={{
              ...ROUNDED,
              justifyContent: "center",
              px: 0,
              minHeight: CONTROLS.layout.railItemH,
              visibility: props.hidden ? "hidden" : undefined,
            }}
          >
            {props.icon}
          </ListItemButton>
        ) : (
          <IconButton
            aria-label={plainName(props.label)}
            aria-haspopup="dialog"
            onClick={(e) => setAt(e.currentTarget)}
            sx={{ visibility: props.hidden ? "hidden" : undefined }}
          >
            {props.icon}
          </IconButton>
        )}
      </IconLabel>
      <Popover
        open={at != null}
        anchorEl={at}
        onClose={() => setAt(null)}
        anchorOrigin={
          right
            ? { vertical: "top", horizontal: "right" }
            : { vertical: "bottom", horizontal: "right" }
        }
        transformOrigin={
          right ? { vertical: "top", horizontal: "left" } : { vertical: "top", horizontal: "right" }
        }
      >
        <Stack
          sx={{
            p: CONTROLS.pad.roomy,
            gap: CONTROLS.gap.toolbar,
            width: right ? CONTROLS.nav.width : undefined,
          }}
        >
          {props.children}
        </Stack>
      </Popover>
    </>
  );
}

/** The way back from a detail shown in its list's place: the arrow, its
 *  word ("Back", or `label`) on hover and as its name. */
export function BackButton(props: { onClick: () => void; label?: string }) {
  const t = useT();
  const label = props.label ?? t("common.back");
  return (
    <IconLabel label={label}>
      <IconButton aria-label={plainName(label)} onClick={props.onClick}>
        <ArrowBackRounded />
      </IconButton>
    </IconLabel>
  );
}

/**
 * A SHEET — a part of a page that has no room
 * beside the rest at this width slides over it: from the right (a side
 * column: the run rail, the turns) or, on a phone, from the bottom. A title
 * and a close glyph on top; Esc and a press beside it close it too.
 */
export function Sheet(props: {
  open: boolean;
  onClose: () => void;
  heading: ReactNode;
  anchor?: "right" | "bottom";
  /** Width from the right (px). */
  width?: number;
  /** The whole window (a phone's champion card). */
  full?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const bottom = props.anchor === "bottom";
  return (
    <Drawer
      anchor={props.full ? "right" : (props.anchor ?? "right")}
      open={props.open}
      onClose={props.onClose}
      slotProps={{
        paper: {
          sx: props.full
            ? { width: "100%", height: "100%" }
            : bottom
              ? {
                  maxHeight: CONTROLS.layout.sheetMaxH,
                  borderTopLeftRadius: (theme: Theme) => theme.spacing(CONTROLS.layout.sheetRadius),
                  borderTopRightRadius: (theme: Theme) =>
                    theme.spacing(CONTROLS.layout.sheetRadius),
                }
              : { width: `min(100vw, ${props.width ?? CONTROLS.layout.sideSheetW}px)` },
        },
      }}
    >
      <Stack sx={{ p: CONTROLS.pad.roomy, gap: CONTROLS.gap.toolbar, minHeight: 0, flex: 1 }}>
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          {props.full && <BackButton onClick={props.onClose} />}
          <SectionTitle>{props.heading}</SectionTitle>
          <Box sx={{ flex: 1 }} />
          {!props.full && (
            <IconLabel label={t("common.close")}>
              <IconButton aria-label={t("common.close")} onClick={props.onClose}>
                <CloseRounded />
              </IconButton>
            </IconLabel>
          )}
        </Stack>
        <Box sx={{ ...SCROLL_COLUMN, minHeight: 0, flex: 1 }}>{props.children}</Box>
      </Stack>
    </Drawer>
  );
}

/**
 * A phone's page pickers folded into ONE row.
 * The row reads what is picked ("Classic · 30 days · Yours") and opens a
 * bottom sheet that holds the pickers themselves; the page's tab strip stays
 * the only sticky band.
 */
export function PickerSummary(props: {
  /** What is picked, as the row shows it. */
  summary: string;
  /** The sheet's title (and the row's name for a screen reader). */
  heading: string;
  /** Only the glyph, at the end of a row that already says what is there. */
  compact?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {props.compact ? (
        <IconLabel label={props.heading}>
          <IconButton
            data-picker-summary=""
            aria-label={plainName(props.heading)}
            onClick={() => setOpen(true)}
          >
            <TuneRounded />
          </IconButton>
        </IconLabel>
      ) : (
        <Button
          data-content-row=""
          data-picker-summary=""
          aria-label={plainName(props.heading)}
          onClick={() => setOpen(true)}
          startIcon={<TuneRounded />}
          endIcon={<ArrowDropDownRounded />}
          sx={{ justifyContent: "flex-start", width: "100%", minWidth: 0 }}
        >
          <TruncatedText variant="body" sx={{ flex: 1, textAlign: "left" }} text={props.summary} />
        </Button>
      )}
      <Sheet anchor="bottom" open={open} onClose={() => setOpen(false)} heading={props.heading}>
        <Stack sx={{ gap: CONTROLS.gap.section }}>{props.children}</Stack>
      </Sheet>
    </>
  );
}

/**
 * Read-only status: colored dot + short label. Square-ish corners (visibly
 * NOT a button), tabular numerals. Pass `minWidth` (a CONTROLS.slots entry)
 * wherever the badge sits in a row whose neighbors must not move; pass
 * `label={null}` to keep the slot reserved but quiet.
 */
export function StatusBadge(props: {
  label: ReactNode;
  color?: BadgeColor;
  minWidth?: number;
  tip?: string;
}) {
  // ONE plate: the tip while the label fits; once it
  // is cut, the label in full over the tip.
  const { measure: measureLabel, cut: labelCut } = useCutText();
  const text = shownText(props.label);
  const tip =
    props.label == null ? undefined : labelCut && text !== "" ? (
      <IconLabelPlate label={text} detail={props.tip} />
    ) : (
      props.tip
    );
  return (
    <Explainer bare tip={tip}>
      <Stack
        direction="row"
        spacing={0.75}
        sx={{
          alignItems: "center",
          ...BADGE_FRAME,
          minWidth: props.minWidth,
          visibility: props.label == null ? "hidden" : undefined,
          flex: "0 0 auto",
        }}
      >
        <ColorDot badgeColor={props.color} />
        <Typography
          ref={measureLabel}
          variant="label"
          noWrap
          sx={{ ...TABULAR, color: "text.primary" }}
        >
          {typeof props.label === "string" ? nameMarks(props.label) : props.label}
        </Typography>
      </Stack>
    </Explainer>
  );
}

/**
 * A status reading you can PRESS to park what it reports
 * — the bridge's polling, the creator's gear exchange.
 *
 * Deliberately the twin of `StatusBadge` down to the pixel: same frame, same
 * dot, same label, so the cluster reads as ONE row of readings rather than a
 * row of readings with two buttons wedged into it. Badges stay unclickable
 * (see the vocabulary note at the top of this file) — this is the separate
 * thing, named separately, for the ones that DO act.
 *
 * Parked, the dot goes `warning` whatever the reading underneath says: the
 * user's own hold is the more important fact, and it is the one thing they
 * can undo from here.
 *
 * `MaybeIconLabel` rather than a bare `Tooltip` so the hover keeps working
 * when the switch is disabled — a disabled button swallows its own pointer
 * events, and "why can't I press this" is exactly when the explanation is
 * wanted (house rule). `name` rides the plate's TITLE line and `tip` its
 * detail line: the title is a NAME, and a whole sentence put there would
 * become the button's accessible name.
 */
export function StatusSwitch(props: {
  /** The pill's word — its visible label AND its accessible name, which are
   *  the same fact and so are given once. A string rather than a `ReactNode`
   *  for exactly that: `aria-label` cannot take a node. */
  name: string;
  /** An accessible name apart from the word, where the word is a sidebar
   *  entry's too (two buttons of one name). */
  aria?: string;
  color?: BadgeColor;
  paused: boolean;
  onToggle: () => void;
  disabled?: boolean;
  /** The press STARTS something (nothing runs yet): the play glyph, without
   *  the parked colour. */
  start?: boolean;
  /** What the pill currently reads, as a sentence. The plate's DETAIL line,
   *  never its title — see the note above. */
  tip?: ReactNode;
  /** The pill's picture, shown instead of
   *  its word while the bar is compact (`PillsCompactContext`). */
  icon?: ReactElement;
}) {
  const compact = use(PillsCompactContext) && props.icon != null;
  return (
    <MaybeIconLabel label={props.name} detail={props.tip}>
      <ButtonBase
        onClick={props.onToggle}
        disabled={props.disabled}
        aria-label={plainName(props.aria ?? props.name)}
        aria-pressed={props.paused}
        sx={STATUS_PILL_SX}
      >
        <ColorDot badgeColor={props.paused ? "warning" : props.color} />
        {compact ? (
          <Box component="span" sx={{ display: "flex", ...PILL_GLYPH_SX, color: "text.primary" }}>
            {props.icon}
          </Box>
        ) : (
          <Typography variant="label" noWrap sx={{ ...TABULAR, color: "text.primary" }}>
            {props.name}
          </Typography>
        )}
        {/* What a click does: pause while running, resume while paused. A
            switch that cannot act shows none — it would promise a press. */}
        {!compact &&
          !props.disabled &&
          (props.paused || props.start ? (
            <PlayArrowRounded sx={PILL_GLYPH_SX} />
          ) : (
            <PauseRounded sx={PILL_GLYPH_SX} />
          ))}
      </ButtonBase>
    </MaybeIconLabel>
  );
}

/** Counts in a pill, each behind the icon of what it counts, then a tail
 *  ("· 17:09") — the header's sync pill. The icons say WHAT, so the pill
 *  stays short; the pill's hover says the same in words. */
export function PillCounts(props: {
  items: { icon: ReactElement; value: ReactNode }[];
  tail?: ReactNode;
}) {
  return (
    // Line height 1 and centred boxes: the icons and the digits share one
    // centre line instead of the text's baseline, which sat them off-centre.
    <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1, lineHeight: 1 }}>
      {props.items.map((item, i) => (
        <Box key={i} component="span" sx={{ display: "flex", alignItems: "center", gap: 0.4 }}>
          <Box component="span" sx={{ display: "flex", ...PILL_GLYPH_SX }}>
            {item.icon}
          </Box>
          {item.value}
        </Box>
      ))}
      {props.tail != null && (
        <Box component="span" sx={{ color: "text.secondary" }}>
          {props.tail}
        </Box>
      )}
    </Box>
  );
}

/** A header pill that DOES something once (the sync) — `StatusSwitch`'s frame,
 *  dot and words, with the action's glyph at its end, or a spinner while the
 *  action runs. */
export function StatusAction(props: {
  /** The hover's title and the accessible name — the verb. */
  name: string;
  /** What the pill reads (the state it reports), shown in full, never cut. */
  text: ReactNode;
  color?: BadgeColor;
  glyph: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  tip?: ReactNode;
  "data-testid"?: string;
}) {
  const compact = use(PillsCompactContext);
  return (
    <MaybeIconLabel
      label={props.name}
      detail={
        compact ? (
          <Stack component="span">
            <Box component="span" sx={{ display: "flex" }}>
              {props.text}
            </Box>
            {props.tip}
          </Stack>
        ) : (
          props.tip
        )
      }
    >
      <ButtonBase
        onClick={props.onClick}
        disabled={props.disabled || props.busy}
        aria-label={plainName(props.name)}
        data-testid={props["data-testid"]}
        sx={STATUS_PILL_SX}
      >
        <ColorDot badgeColor={props.color} />
        {/* Compact, the reading moves into the hover. */}
        {!compact && (
          <Typography
            variant="label"
            component="span"
            sx={{
              display: "flex",
              alignItems: "center",
              flex: 1,
              minWidth: 0,
              whiteSpace: "nowrap",
              ...TABULAR,
              color: "text.primary",
            }}
          >
            {props.text}
          </Typography>
        )}
        {/* One slot for the glyph and the spinner, so starting the action
            does not nudge anything beside it. */}
        <Box
          component="span"
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: CONTROLS.actionGlyph,
            flex: "0 0 auto",
            ...PILL_GLYPH_SX,
          }}
        >
          {props.busy ? (
            <CircularProgress size={CONTROLS.actionGlyph - 2} />
          ) : (
            !props.disabled && props.glyph
          )}
        </Box>
      </ButtonBase>
    </MaybeIconLabel>
  );
}

/**
 * Micro annotation: a count or a one-word tag. The ONE definition — table
 * cells, gate labels and the like all use this geometry.
 */
export function CountBadge(props: {
  label: ReactNode;
  color?: BadgeColor;
  /** A colour outside the palette's tones (the manual's pins: `MANUAL_PIN`). */
  hue?: string;
  tip?: string;
}) {
  const color = props.color ?? "default";
  const tone = props.hue ?? (color === "default" ? null : `${color}.main`);
  const badge = (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        height: CONTROLS.microHeight,
        px: 0.75,
        border: 1,
        borderRadius: CONTROLS.microRadius,
        fontSize: CONTROLS.microFont,
        lineHeight: 1,
        whiteSpace: "nowrap",
        ...TABULAR,
        borderColor: tone ?? "divider",
        color: tone ?? "text.secondary",
        cursor: props.tip ? "help" : undefined,
      }}
    >
      {props.label}
    </Box>
  );
  return props.tip ? <Tooltip title={hoverMarks(props.tip)}>{badge}</Tooltip> : badge;
}

/**
 * A STATE as a glyph: the boss in a fight, a run stopped early, a run that
 * theorycrafted, a team with no plan yet. The word lives in the hover
 * (`IconLabel`) and in the mark's accessible name, so a screen reader and a
 * test read the same word the badge used to show.
 *
 * Why a mark and not a `CountBadge`: a pick row's status track is FIXED at
 * one word badge plus one of these (`CONTROLS.pickRow.status`). Two word
 * badges ran to 120px and the name — the only shrinking part of the row —
 * paid for the second. A glyph says "partial" in
 * 22px; the word is one hover away.
 */
export function StatusMark(props: {
  icon: ReactNode;
  /** The word — the hover's lead and the accessible name. */
  label: string;
  /** What it means, under the word. */
  detail?: string;
  color?: BadgeColor;
  /** Tint the glyph rather than paint it at full strength. For a mark that
   *  is on MOST rows of a list — a fight's outcome — where a column of
   *  saturated glyphs reads as a column of alarms.
   *  A mark that is the exception (a boss, a partial run) stays full. */
  quiet?: boolean;
  /** A slow fade in and out — for a mark that APPEARS on a surface the user
   *  is editing and would otherwise be missed. */
  breathe?: boolean;
}) {
  const color = props.color ?? "default";
  return (
    <IconLabel label={props.label} detail={props.detail}>
      <Box
        component="span"
        role="img"
        aria-label={plainName(props.label)}
        sx={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: CONTROLS.statusMark,
          height: CONTROLS.statusMark,
          borderRadius: CONTROLS.microRadius,
          color: color === "default" ? "text.secondary" : `${color}.main`,
          opacity: props.quiet ? CONTROLS.statusMarkQuiet : undefined,
          flex: "0 0 auto",
          cursor: "help",
          "& svg": { fontSize: CONTROLS.statusMarkGlyph },
          ...(props.breathe && {
            ...BREATHE_KEYFRAMES,
            animation: BREATHE_ANIMATION,
            [REDUCED_MOTION]: { animation: "none" },
          }),
        }}
      >
        {props.icon}
      </Box>
    </IconLabel>
  );
}

/** The boss in a fight, as a MARK: the one glyph the fight-seed list and
 *  the archive share, so a boss reads the same on both. A word badge here
 *  was the second word on the row, and the name paid for it. */
export function BossMark() {
  const t = useT();
  const { Icon } = MEANING_GLYPHS.boss;
  return <StatusMark icon={<Icon />} label={t("fightSeed.bossBadge")} color="warning" />;
}

/** How a fight WENT, as a mark: an outlined tick or cross, the word in its
 *  hover. The same two surfaces draw it, so an
 *  outcome reads the same in the seed menu and in the archive.
 *
 *  Colour AND shape, never colour alone — a tick and a cross tell the two
 *  apart for a reader who cannot tell green from red, which a pair of
 *  coloured dots would not.
 *
 *  OUTLINED, and quiet (the filled discs were "too
 *  much in your face"). A list of thirty losses is the normal state of an
 *  archive, and a column of solid red discs reads as thirty errors — the
 *  outcome is a fact about a row, not an alarm. The glyph's own shape
 *  carries the meaning; the colour only tints it.
 *
 *  An outcome the capture cannot judge (no turns) draws NOTHING rather than
 *  guessing, so this is only ever called with a real verdict. */
export function OutcomeMark({
  victory,
  detail,
}: {
  /** null = a run of fights that went BOTH ways. A tick would be a claim
   *  about only some of them and a cross about the others, so a mixed run
   *  gets its own neutral glyph and its counts ride the hover. */
  victory: boolean | null;
  /** Replaces the explanation under the word — a folded run says how many
   *  fights it stands for. */
  detail?: string;
}) {
  const t = useT();
  // The registry's glyphs (`MEANING_GLYPHS`): one picture per meaning.
  const { won: Won, lost: Lost, mixed: Mixed } = MEANING_GLYPHS;
  if (victory == null)
    return (
      <StatusMark icon={<Mixed.Icon />} label={t("archive.mixedOutcome")} detail={detail} quiet />
    );
  return (
    <StatusMark
      icon={victory ? <Won.Icon /> : <Lost.Icon />}
      label={t(victory ? "teamMode.won" : "teamMode.lost")}
      detail={detail}
      color={victory ? "success" : "error"}
      quiet
    />
  );
}

/**
 * A small read-only badge carrying a game icon + micro label (turn-order
 * rail, granted-skill lists). `highlight` colors the border/text (the acting
 * unit); `labelMinWidth` reserves label width where values tick.
 */
export function IconBadge(props: {
  icon: ReactNode;
  label: ReactNode;
  highlight?: boolean;
  labelMinWidth?: number;
}) {
  return (
    <Stack
      direction="row"
      spacing={0.5}
      sx={{
        alignItems: "center",
        border: 1,
        borderColor: props.highlight ? "primary.main" : "divider",
        borderRadius: CONTROLS.badgeRadius,
        pl: 0.4,
        pr: 0.75,
        py: 0.2,
      }}
    >
      {props.icon}
      <Typography
        variant="tint"
        noWrap
        sx={{
          color: props.highlight ? "primary.main" : "text.secondary",
          fontSize: CONTROLS.microFont,
          ...TABULAR,
          minWidth: props.labelMinWidth,
          textAlign: props.labelMinWidth ? "right" : undefined,
        }}
      >
        {props.label}
      </Typography>
    </Stack>
  );
}

/** `IconLabel` when there IS a label, otherwise the bare child — so an
 *  optional hover name never leaves an empty plate behind. The label is a
 *  NAME: why a control is dead is a sentence, and goes in `detail` here or
 *  in `<Explainer wrap>` (same anchor span) — never in the title. */
export function MaybeIconLabel(props: {
  label?: ReactNode;
  detail?: ReactNode;
  /** Stretch the anchor span — same reason as `IconLabel`'s: a control that
   *  fills its cell must not be shrunk to its text by the wrapper. */
  fullWidth?: boolean;
  /** No wrapper span — `IconLabel`'s `bare`. Also what a child that must
   *  SHRINK needs: the span is `flex: 0 0 auto`. */
  bare?: boolean;
  children: ReactNode;
}) {
  return props.label == null ? (
    <>{props.children}</>
  ) : (
    <IconLabel
      label={props.label}
      detail={props.detail}
      fullWidth={props.fullWidth}
      bare={props.bare}
    >
      {props.children}
    </IconLabel>
  );
}

/** The THIRD hover idiom, beside `IconLabel` and `HoverCard`:
 *  prose that DESCRIBES a control which already says what it
 *  is — why a button is dead, what a toggle changes, which gesture a row
 *  answers to. No title, because there is no name to give: a control
 *  wearing its own label would have the plate repeat it back.
 *
 *  The three split by what the hover IS, not by how it looks:
 *   - `IconLabel` — the anchor has NO words of its own; the plate supplies
 *     its NAME as the title, with an optional detail under it.
 *   - `HoverCard` — a rich PREVIEW that reads as a panel (a gear piece).
 *   - `Explainer` — sentences ABOUT a control that is already named.
 *
 *  `describeChild` is the whole reason this is its own component rather
 *  than a bare `Tooltip`: MUI's default promotes a tooltip to the child's
 *  `aria-label`, which RENAMES a labelled button to the entire sentence —
 *  a screen reader then announces "six armor slots" where the button says
 *  "Artifacts". Describing leaves the name alone and attaches the prose as
 *  a description, which is what it is. Every call site got this right or
 *  wrong by hand before; now it cannot be spelled wrong.
 *
 *  Pass `TipContent` / `TipList` / `GestureLegend` as the body for anything
 *  past one sentence. An empty or nullish `tip` renders the bare child, so
 *  a conditional explanation needs no `disableHoverListener` dance. */
export function Explainer(
  props: {
    tip?: ReactNode;
    placement?: TooltipProps["placement"];
    children: ReactNode;
  } & (
    | {
        /** Anchor the plate on a span of our own instead of the child itself —
         *  needed when the child is DISABLED (it swallows the pointer events
         *  the hover needs) or is plain text rather than one element. Same job
         *  as `MaybeIconLabel`'s anchor span, spelled for a describing hover.
         *
         *  Required for anything but a single element: MUI hands the tooltip's
         *  listeners to its child by cloning it, which plain text cannot
         *  receive. */
        wrap: true;
        bare?: never;
        /** Stretch the anchor span — a control that fills its cell. */
        fullWidth?: boolean;
      }
    | {
        /** Anchor on the CHILD itself, adding no wrapper — the same escape
         *  `IconLabel` has, for the board/video card's engineered layout. It is
         *  what the default already does; passing it says the bare anchor is
         *  REQUIRED here, so nobody adds a wrapper later and quietly moves a
         *  layout that is pinned to the pixel.
         *
         *  Which only holds if it is ENFORCED, so the two are mutually
         *  exclusive here: `bare` beside `wrap` is a compile error rather than
         *  a wrapper silently winning over the prop that asked for none. */
        bare: true;
        wrap?: never;
        fullWidth?: never;
      }
    | { wrap?: never; bare?: never; fullWidth?: never }
  ),
) {
  // `""` counts as nothing: several call sites build the sentence eagerly
  // and blank it when there is none, which is why they all carried
  // `disableHoverListener={x == null}` beside the title.
  if (props.tip == null || props.tip === "") return <>{props.children}</>;
  const tip = hoverMarks(props.tip);
  return (
    <Tooltip
      describeChild
      placement={props.placement ?? "top"}
      // Plain text holds nothing that asks `useInPlate`, and MUI describes
      // the child by it while the plate is shut: it stays a string.
      title={typeof tip === "object" ? <InPlateContext value={true}>{tip}</InPlateContext> : tip}
    >
      {props.wrap ? (
        <HoverAnchor fullWidth={props.fullWidth}>{props.children}</HoverAnchor>
      ) : (
        (props.children as ReactElement)
      )}
    </Tooltip>
  );
}

/** Text that ELLIPSES and carries its own hover — the last native `title=`
 *  in the app, replaced.
 *
 *  The native attribute survived a long time here because the case is
 *  genuinely not an explanation: the hover shows the SAME string the element
 *  already displays, just untruncated. But the OS plate is slow, unstyled,
 *  and shows for neither touch nor keyboard, so it went too — and the
 *  replacement has to own BOTH halves. An `IconLabel` wrapped around
 *  existing markup would not do: its anchor span lands between a flex row
 *  and the text tuned to shrink inside it (`minWidth: 0`, a fixed track,
 *  an `Alert`'s clipped message), and the truncation that made the hover
 *  necessary breaks. Here the clamp and the plate are one component, so the
 *  sx that shrinks it and the hover that unrolls it cannot drift apart.
 *
 *  The plate appears only when the text is ACTUALLY cut: a hover that
 *  repeats a line already fully readable is noise, which the native
 *  attribute at least got right by accident (browsers suppress it for
 *  untruncated text only if you never set it). Measured on the node, so a
 *  window resize or a longer neighbour re-decides it.
 *
 *  `lines` ellipses after N lines instead of one — a stage name clamped to
 *  three keeps its shape, and the hover still unrolls the whole thing. */
export function TruncatedText(props: {
  /** The string shown AND unrolled. Plain text, because a hover that
   *  repeats markup is a preview — that is `HoverCard`. */
  text: string;
  /** Text role, as everywhere else — the plate never re-decides the size. */
  variant?: TypographyProps["variant"];
  lines?: number;
  sx?: TypographyProps["sx"];
  placement?: TooltipProps["placement"];
  component?: React.ElementType;
  onClick?: React.MouseEventHandler;
  /** Specs anchor on the TEXT node, not the wrapper — a hover that comes and
   *  goes with the measurement must not move where a test looks. */
  "data-testid"?: string;
}) {
  return (
    <MeasuredHover label={props.text} placement={props.placement}>
      {/* The render-prop form: no node of its own, so the text stays the
          direct child of its row — a `Stack`'s spacing (a sibling selector)
          and a grid's tracks reach it exactly as they reached the bare
          `Typography` it replaces. */}
      {(ref) => (
        <Typography
          ref={ref}
          variant={props.variant}
          component={props.component ?? "span"}
          data-testid={props["data-testid"]}
          onClick={props.onClick}
          sx={{
            ...TRUNCATES,
            ...(props.lines == null
              ? // A block, so the line ellipses at its parent's edge whatever
                // that parent is: an inline span takes no width and never cuts.
                ELLIPSES
              : lineClamp(props.lines)),
            ...props.sx,
          }}
        >
          {nameMarks(props.text)}
        </Typography>
      )}
    </MeasuredHover>
  );
}

/** The user's OWN words in a hover (a team's note): their line breaks kept,
 *  on a line of their own under whatever the plate says above them. */
export function NoteText(props: { text: string; "data-testid"?: string }) {
  return (
    <Box
      component="span"
      data-testid={props["data-testid"]}
      sx={{ display: "block", whiteSpace: "pre-line" }}
    >
      {nameMarks(props.text)}
    </Box>
  );
}

/** Arms a hover ONLY while its child is actually overflowing — the half of
 *  `TruncatedText` that markup with its own shape (`SectionTitle`'s diamond
 *  and gold, a fixed-width row track) needs without giving up that shape.
 *
 *  The measurement is the whole point. A hover that repeats a line already
 *  readable in full is noise on every row of a list, and that is the one
 *  thing the native `title=` got right for free: a browser shows nothing
 *  when there is nothing to unroll. Doing it ourselves means measuring.
 *
 *  The overflow lives on the CHILD (it owns the `nowrap`/clamp), so the CHILD
 *  is both what gets measured and what the plate is anchored to. The wrapper
 *  this renders is `display: contents` — no box of its own — and the child is
 *  reached through it.
 *
 *  Both halves of that are load-bearing, and each was a bug the other way:
 *
 *  - A REAL wrapper box (an `inline-flex` span) is the very thing that breaks
 *    the truncation this exists to hover over. It becomes the flex item in
 *    the child's place, so a caller's `flex: 1` / `minWidth: 0` stop reaching
 *    the row; the text is no longer squeezed, the observer un-arms the hover,
 *    the wrapper goes away and the text is cut again — an unbounded
 *    oscillation. It also un-shrinks `SectionTitle`, which is the horizontal
 *    scrollbar a user reported.
 *  - But a `display: contents` element has NO box, so its
 *    `getBoundingClientRect()` is all zeros: handed to Popper as the anchor,
 *    the plate lands at the top-left of the viewport. So the measured child
 *    is passed as an explicit `anchorEl` and the wrapper only carries the
 *    listeners.
 *
 *  Boxless is still not INVISIBLE: the span is a node, and a caller whose
 *  shape is read by something walking the DOM (a spec's `../..` from a
 *  label) counts levels. Those pass `children` as a FUNCTION instead and put
 *  the ref on their own element, so no node is added at all. */
export function MeasuredHover(props: {
  label: string;
  placement?: TooltipProps["placement"];
  /** The element shows a SHORTER form than `label` (`FitName`'s short name):
   *  the plate is armed whatever the measurement says, since the full text
   *  is not on screen even when nothing is cut. */
  shortened?: boolean;
  children: ReactNode | ((ref: (node: HTMLElement | null) => void) => ReactNode);
}) {
  const { el, cut, measure: keepEl } = useCutText();
  const inPlate = useInPlate();
  // Through the boxless wrapper the measured element is its child; on the
  // render-prop path the caller already handed us the right node.
  const takeHost = useCallback(
    (node: HTMLElement | null) => keepEl((node?.firstElementChild as HTMLElement | null) ?? node),
    [keepEl],
  );
  const host =
    typeof props.children === "function" ? (
      // The caller owns the node: the ref lands straight on the element that
      // carries the clamp, and this component renders nothing of its own.
      props.children(keepEl)
    ) : (
      <Box
        component="span"
        // A callback ref onto the child THROUGH the boxless wrapper: the
        // element that owns the clamp is the one measured and the one
        // anchored.
        ref={takeHost}
        sx={{ display: "contents" }}
      >
        {props.children}
      </Box>
    );
  // An empty label has nothing to unroll — the same `""`-is-nothing rule
  // `Explainer` keeps, so a blank slot can never float an empty plate. And
  // never a plate inside a plate (`InPlateContext`).
  if ((!cut && !props.shortened) || props.label === "" || el == null || inPlate) return host;
  // Not `Explainer`: this is the text's own NAME arriving in full, not prose
  // about a control — so it wears the gold plate every other name wears, and
  // must not be promoted to a description of the element it sits on.
  return (
    <Tooltip
      placement={props.placement ?? "top"}
      title={<IconLabelPlate label={props.label} />}
      slotProps={{ popper: { anchorEl: el } }}
    >
      {/* One element either way: the boxless wrapper, or the single element a
          render-prop caller returned with the ref on it. */}
      {host as ReactElement}
    </Tooltip>
  );
}

/** The MEASURING half of `MeasuredHover`, on its own: is the element behind
 *  `ref` cut right now? For text whose element ALREADY carries a hover that
 *  says something else: that one hover stays the only
 *  plate, and while `cut` it leads with the full text — the existing
 *  explanation under it (`IconLabelPlate`'s label over its detail). */
export function useCutText(): {
  /** The callback ref for the element that carries the clamp. */
  measure: (node: HTMLElement | null) => void;
  cut: boolean;
  el: HTMLElement | null;
} {
  // The measured node in STATE, not a ref: it is read during render (as the
  // plate's anchor), and arriving is what has to re-render.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [cut, setCut] = useState(false);
  // A STABLE callback ref that never lets go of a live node. Both halves earn
  // their keep, and each was a "Maximum update depth exceeded" without the
  // other: an inline arrow is a NEW ref every render, so React detaches it
  // (`null`) and reattaches it each time — and arming the hover re-parents
  // the anchor under a `Tooltip`, which detaches it again. Ignoring the
  // `null` leg keeps the anchor across that move, and bailing when the node
  // has not actually changed stops the re-render that would repeat it.
  const keepEl = useCallback((found: HTMLElement | null) => {
    if (found != null) setEl((was) => (was === found ? was : found));
  }, []);
  // `useEffect`, not layout: nothing MOVES on the answer — only whether a
  // hover is armed — so a paint before the measure costs nothing, while a
  // synchronous layout pass per row of a long list would cost plenty.
  //
  // Only the node in the dep list: `cut` is a MEASUREMENT of the laid-out
  // box, and no prop determines it — the same label is cut in a narrow
  // column and whole in a wide one. The observers are what re-decide it.
  useEffect(() => {
    if (el == null) return;
    // The node's own box decides it, and that changes without the text
    // changing: a resized window, a sibling badge appearing, a column
    // reflowing. `ResizeObserver` catches all three AND fires once on
    // observe, which is the first measurement — so there is no separate
    // initial call, and none at render, where the box does not exist.
    const check = () =>
      setCut(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    const ro = new ResizeObserver(check);
    ro.observe(el);
    // A new text in a box whose size its track sets (a grid cell, a clamp)
    // leaves the box as it was, so the resize observer never hears of it.
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, characterData: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [el]);
  return { measure: keepEl, cut, el };
}

/** A STAT'S NAME in its own colour ("SPD" in SPD's), the way every stat list
 *  in the app names one (`STAT_COLORS`, the sellfile creator's palette).
 *  Inline: it sits in a sentence (`tNodes`) as well as in a grid. By solver
 *  `axis` (an anomalous one brings its own `name`) or by ENGINE `stat` name,
 *  the way battle surfaces speak; `name` overrides the shown word. */
export function StatName(props: ({ axis: number } | { stat: string }) & { name?: ReactNode }) {
  const color = "axis" in props ? solverAxisColor(props.axis) : STAT_COLOR_BY_NAME[props.stat];
  const name =
    props.name ??
    ("axis" in props ? STAT_LABELS[props.axis] : (STAT_SHORT[props.stat] ?? props.stat));
  return (
    <Box component="span" sx={{ color }}>
      {name}
    </Box>
  );
}

/** The words a slot shows, for `MeasuredHover` to unroll: a string or a
 *  number as written, anything richer `""` — which arms nothing, so markup
 *  never floats an empty or half plate. */
function shownText(node: ReactNode): string {
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

/**
 * The app's ONE way of listing stats: coloured name, value right-aligned on
 * tabular figures, pairs flowing down columns. It is what the champion summary
 * card has always drawn; naming it here means the Scenario tab's area bonuses
 * and anything else that lists stats read identically instead of each
 * inventing a layout.
 *
 * A `value` is any node, so a row can be read-only text or an editable field —
 * the shape of the list is the same either way.
 */
export function StatGrid(props: {
  /** `value2` adds a second value column (the team card's now | saved).
   *  Rows must then ALL carry it, or the grid tears. */
  rows: { key: string; label: ReactNode; value: ReactNode; value2?: ReactNode }[];
  /** Label/value pairs per row. One (the champion card) reads as a column;
   *  more fits eight stats into a card without a scroll. */
  pairs?: number;
  /** The two value columns' names ("clearly state
   *  whether this is the current gear or the saved gear"). Laid OVER the
   *  gap above the first row (`StatHead`), so naming the columns moves
   *  nothing. */
  heads?: [string, string];
  /** Values flush LEFT beside their labels rather than in a right-aligned
   *  column — a hover card read top to bottom (the stage picker's faces). */
  start?: boolean;
}) {
  const two = props.rows.some((r) => r.value2 !== undefined);
  const cell = props.start ? { ...VALUE_CELL, justifySelf: "start" } : VALUE_CELL;
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: two
          ? "max-content max-content max-content"
          : `repeat(${props.pairs ?? 1}, max-content max-content)`,
        columnGap: CONTROLS.gap.toolbar,
        rowGap: CONTROLS.gap.wrap,
        alignItems: "center",
        alignContent: "start",
      }}
    >
      {props.rows.map((r, row) => (
        <Box key={r.key} sx={{ display: "contents" }}>
          <Typography variant="label">{r.label}</Typography>
          <Box sx={cell}>
            {r.value}
            {row === 0 && two && props.heads && <StatHead text={props.heads[0]} />}
          </Box>
          {two && (
            <Box sx={VALUE_CELL}>
              {r.value2}
              {row === 0 && props.heads && <StatHead text={props.heads[1]} />}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}

const VALUE_CELL = {
  justifySelf: "end",
  ...TABULAR,
  position: "relative",
} as const;

/** A value column's name, hung ABOVE its first cell — out of the flow, so
 *  naming the column moves nothing — and right-aligned with its numbers. */
function StatHead(props: { text: string }) {
  return (
    <Typography
      variant="caps"
      sx={{
        position: "absolute",
        right: 0,
        bottom: "100%",
        lineHeight: 1,
        letterSpacing: "0.04em",
        whiteSpace: "nowrap",
        pointerEvents: "none",
        // Quiet: a caption for the column, never
        // louder than the numbers under it.
        color: "text.secondary",
        opacity: CONTROLS.statHeadOpacity,
      }}
    >
      {props.text}
    </Typography>
  );
}

/** One of two values that answer the same question side by side — the team
 *  card's Saved | Now: green where it is the higher
 *  of the two, red where the lower, grey where both read the same at display
 *  precision (judged on the formatted text, so a difference the format rounds
 *  away stays grey). Every stat on the sheet is better higher. */
export function ComparedValue(props: { value: number; other: number; fmt: (v: number) => string }) {
  const move = shownMove(props.value, props.other, props.fmt);
  return (
    <Typography
      variant="label"
      sx={{
        color: move === "same" ? "text.secondary" : move === "up" ? "success.main" : "error.main",
      }}
    >
      {props.fmt(props.value)}
    </Typography>
  );
}

// ---- the picked-things row ------------------------------------------------
// ONE vocabulary for "a big catalogue, a few picks":
// `+ Add` opens the catalogue, each pick stays on the row as a `PickChip`.
//
// Three rules the old effect chips broke, each of them a real defect:
//  1. A chip NAMES ITSELF. The name is the thing you scan for, so it can
//     never live on the hover plate alone — two members of one effect family
//     are indistinguishable at icon size.
//  2. Two hit targets, both labelled: the BODY opens the pick's editor, the
//     ✕ removes it. Removal is the marked gesture, never the whole chip —
//     a mis-click used to destroy a pick with nothing to undo.
//  3. `+ Add` is loud only while the row is EMPTY (then it is the only thing
//     to do) and steps back to text once a pick exists, so the data outranks
//     the button.

/** True where chips are DISPLAY ONLY — no editor, no ✕, no hover: the
 *  "+N more" plate a `PickRow` floats. A pick edited from inside a hover
 *  would anchor its popover to a chip that vanishes when the plate closes. */
const InertPicksContext = createContext(false);

/** A chip's frame alone — the `PickChip` outline around anything that is one
 *  item of a row of them (a set combination met in the arena), so a row of
 *  icons and numbers reads as items rather than one run-on line. */
export function ChipFrame({ children }: { children: ReactNode }) {
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        height: CONTROLS.buttonHeight,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        px: 0.75,
        gap: CONTROLS.gap.wrap,
      }}
    >
      {children}
    </Stack>
  );
}

/** One picked thing: art, its NAME, its own value, and the ✕ that removes it. */
export function PickChip(props: {
  /** The pick's name. Always rendered — never hover-only. A STRING so the
   *  ellipsis can unroll on hover (`MeasuredHover`); a colour goes in
   *  `labelColor`, the same split `FieldRow` makes. */
  label: string;
  labelColor?: string;
  /** The pick's own value (a strength, a member count), if it has one. */
  value?: ReactNode;
  /** Leading art — a `GameIcon`, a `ColorDot`. */
  icon?: ReactNode;
  /** Buff/debuff accent; omitted leaves the plain outline. */
  accent?: "success" | "error";
  /** Hover plate for the chip BODY — say what editing it does. */
  tip?: ReactNode;
  /** Body click: the pick's editor, anchored to the chip. Omit when a pick
   *  has nothing to edit — the body is then inert and reads as plain text. */
  onEdit?: (anchor: HTMLElement) => void;
  onRemove: () => void;
  /** Names the pick in the remove hover and for assistive tech. Already
   *  translated by the caller — it is usually a game name, not catalog copy. */
  removeLabel: string;
  /** Reserved trailing slot (a `TodoGlyph` on a not-yet-scored pick). */
  marker?: ReactNode;
}) {
  const t = useT();
  const accent = props.accent == null ? undefined : `${props.accent}.main`;
  const inert = use(InertPicksContext);
  const onEdit = inert ? undefined : props.onEdit;
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        height: CONTROLS.buttonHeight,
        border: 1,
        borderColor: accent ?? "divider",
        borderRadius: 1,
        color: accent ?? "text.primary",
        pl: props.icon == null ? 1.25 : 0.75,
        pr: inert ? 1.25 : 0.25,
        gap: CONTROLS.gap.wrap,
        // The strip wraps a chip before it shrinks one, so a name is cut
        // (and unrolls on hover) only where a whole line is too narrow for
        // it; zero here let the art and ✕ overlap.
        minWidth: CONTROLS.pickChipMinW,
        maxWidth: "100%",
        flexShrink: 1,
      }}
    >
      {/* `bare`: the body must be the chip's own flex item so it can SHRINK
          (the name ellipses); the hover's wrapper span is rigid, and with it
          in the way the body kept its width and spilled over the next chip. */}
      <Explainer tip={inert ? undefined : props.tip} bare>
        <Box
          component={onEdit == null ? "span" : "button"}
          onClick={(e: ReactMouseEvent<HTMLElement>) => onEdit?.(e.currentTarget)}
          sx={{
            all: "unset",
            display: "inline-flex",
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            minWidth: 0,
            flexShrink: 1,
            ...(onEdit == null ? {} : { cursor: "pointer" }),
          }}
        >
          {props.icon}
          <MeasuredHover label={props.label}>
            <Typography variant="body" noWrap sx={{ color: props.labelColor ?? "inherit" }}>
              {props.label}
            </Typography>
          </MeasuredHover>
          {props.value != null && (
            // The value stays whole; the NAME is what gives.
            <Typography variant="hint" noWrap sx={{ flexShrink: 0 }}>
              {props.value}
            </Typography>
          )}
        </Box>
      </Explainer>
      {props.marker}
      {inert || (
        <MaybeIconLabel label={t("pick.remove", { label: props.removeLabel })}>
          <Box
            component="button"
            onClick={props.onRemove}
            aria-label={t("pick.remove", { label: props.removeLabel })}
            sx={{
              all: "unset",
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              p: 0.5,
              borderRadius: 1,
              color: "text.secondary",
              "&:hover": { color: "text.primary", bgcolor: "action.hover" },
            }}
          >
            <CloseRounded fontSize="small" />
          </Box>
        </MaybeIconLabel>
      )}
    </Stack>
  );
}

/** Rows in FIRST-SEEN heading order, so a catalog's runs follow the order
 *  the caller listed them in. Rows with no heading form one leading run —
 *  which, when nothing is headed, is the whole list and draws no titles. */
function groupedOptions<T extends { group?: string }>(
  options: readonly T[],
): { heading: string | null; rows: T[] }[] {
  const out: { heading: string | null; rows: T[] }[] = [];
  for (const o of options) {
    const heading = o.group ?? null;
    const last = out[out.length - 1];
    if (last && last.heading === heading) last.rows.push(o);
    else out.push({ heading, rows: [o] });
  }
  return out;
}

/** One entry a [`PickListRow`] offers: a stable key, a name, an accent dot,
 *  optionally how many things it marks, and optionally a heading to sit
 *  under. The shape `tagPickOptions` produces. */
export type PickOption<K extends string | number> = {
  key: K;
  label: string;
  color: string;
  count?: number;
  group?: string;
  /** The portraits that ARE this option's identity, where it has any — a
   *  team is recognised by its champions, not by its name (the pick row's
   *  rule, and `FaceStrip` is the one renderer). Tags have none. */
  faces?: ReactNode;
};

/** A titled All/None header over toggleable entries — the catalogue every
 *  pick row opens. One shape for tags, gear tags and teams, so a fourth
 *  pick can never invent a fourth popover. */
export function PickCatalog<K extends string | number>({
  title,
  anchor,
  onClose,
  options,
  isPicked,
  onAll,
  onNone,
  onToggle,
}: {
  title: string;
  anchor: HTMLElement | null;
  onClose: () => void;
  options: PickOption<K>[];
  isPicked: (key: K) => boolean;
  onAll: () => void;
  onNone: () => void;
  onToggle: (key: K) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  // NONE clears the whole list, so it asks like the row's ✕ (one of three ways to empty it emptied it silently).
  const none = async () => {
    if (!options.some((o) => isPicked(o.key))) return onNone();
    if (
      await confirm({
        title: t("select.clearRowTitle", { row: title }),
        detail: t("select.clearRowConfirmDetail"),
        action: t("common.clear"),
      })
    )
      onNone();
  };
  return (
    <Popover
      open={anchor != null}
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
    >
      <Stack spacing={CONTROLS.gap.wrap} sx={{ p: CONTROLS.gap.toolbar }}>
        {/* "All" and "None" have an unambiguous referent HERE, where the
            thing they act on is on screen. */}
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
          <SectionTitle>{title}</SectionTitle>
          <Box sx={{ flex: 1 }} />
          <Button variant="text" onClick={onAll}>
            {t("pick.all")}
          </Button>
          <Button variant="text" color="error" onClick={() => void none()}>
            {t("pick.none")}
          </Button>
        </Stack>
        {/* CHECKABLE ROWS, not a grid of toggle buttons:
            ticking named things off a list is the gesture the
            champ context menu already owns, so it wears the same row —
            checkbox, colour dot, dimmed count. One shape for "tick some
            tags" wherever it is asked.
            Keyed by POSITION, never by the heading's words: two groups may
            share a name (nothing makes them unique), and the run is what is
            being drawn anyway. */}
        {groupedOptions(options).map((g, i) => (
          <Stack key={i} spacing={CONTROLS.gap.wrap}>
            {g.heading != null && <SectionTitle>{g.heading}</SectionTitle>}
            {/* A `MenuItem` needs a MenuList around it — without one MUI
                throws for the missing context, and the rows also lose the
                arrow-key walk that makes a checklist usable from the
                keyboard. The catalogue is a Popover rather than a Menu, so
                the list has to be named here. */}
            <MenuList dense disablePadding>
              {g.rows.map((o) =>
                checkMenuItem({
                  key: o.key,
                  checked: isPicked(o.key),
                  color: o.color,
                  faces: o.faces,
                  label: o.label,
                  hint: o.count != null && o.count > 0 ? o.count : undefined,
                  onToggle: () => onToggle(o.key),
                }),
              )}
            </MenuList>
          </Stack>
        ))}
      </Stack>
    </Popover>
  );
}

/** A pick row whose value is a LIST OF KEYS: the row, its chips, the
 *  catalogue and all the add / remove / clear / all / none bookkeeping in
 *  ONE place.
 *
 *  Plain `value` / `onChange`, deliberately — the optimizer's own
 *  `PoolPickRow` wraps this with its draft-mutating `set`/`pick` pair, while
 *  Settings' tag vetoes hand over an array and take one back. Keeping the
 *  shared row free of any one screen's settings object is what lets both use
 *  it; an earlier version typed against `OptimizerSettings` could not leave
 *  that tab. */
export function PickListRow<K extends string | number>({
  label,
  tip,
  empty,
  catalogTitle,
  options,
  value,
  onChange,
  disabled,
  disabledReason,
}: {
  label: ReactNode;
  tip?: ReactNode;
  empty: ReactNode;
  /** The catalogue popover's own heading ("Protect", "Use only", …). */
  catalogTitle: string;
  options: PickOption<K>[];
  value: readonly K[];
  onChange: (next: K[]) => void;
  disabled?: boolean;
  disabledReason?: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const toggle = (key: K) =>
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  const clear = () => onChange([]);
  return (
    <PickRow
      label={label}
      tip={tip}
      empty={empty}
      onAdd={setAnchor}
      onClear={clear}
      disabled={disabled}
      disabledReason={disabledReason}
      chips={options
        .filter((o) => value.includes(o.key))
        .map((o) => (
          <PickChip
            key={o.key}
            label={o.label}
            value={o.count != null && o.count > 0 ? o.count : undefined}
            icon={<ColorDot color={o.color} />}
            removeLabel={o.label}
            onRemove={() => toggle(o.key)}
          />
        ))}
    >
      <PickCatalog
        title={catalogTitle}
        anchor={anchor}
        onClose={() => setAnchor(null)}
        options={options}
        isPicked={(key) => value.includes(key)}
        onAll={() => onChange(options.map((o) => o.key))}
        onNone={clear}
        onToggle={toggle}
      />
    </PickRow>
  );
}

/** "Remove all" beside an Add button: an icon that takes every entry off the
 *  list after asking with the count (`docs/ui-rules.md`, "Big removals ask
 *  first"). Off while the list is empty or `why` (a lock) says it is dead. */
export function RemoveAllButton(props: {
  count: number;
  ask: string;
  detail: string;
  onRemove: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  // Why the list cannot be edited right now (an `EditLock`'s reason).
  const why = useEditLock();
  const dead = props.count === 0 || why != null;
  return (
    <Explainer wrap tip={why}>
      <IconLabel label={t("common.removeAll")}>
        <IconButton
          aria-label={t("common.removeAll")}
          color="error"
          disabled={dead}
          onClick={async () => {
            if (
              await confirm({
                title: props.ask,
                detail: props.detail,
                action: t("common.remove"),
              })
            )
              props.onRemove();
          }}
        >
          <BinIcon fontSize="small" />
        </IconButton>
      </IconLabel>
    </Explainer>
  );
}

/** How many picks a row SPELLS before the value becomes a count — the slots
 *  tab's rule for its stat facets, applied to every pick row (rows grew a line per pick). */
const NAMED_PICKS = 2;

/** The row those chips live on: label, `+ Add`, the picks — or one word
 *  saying what nothing-picked means. Up to two picks are chips with their
 *  whole names, the second on a line of its own where both do not fit; more become
 *  "{n} picked" whose hover lists every pick; a folded pick is edited from
 *  the catalogue, or cleared with the rest. */
export function PickRow(props: {
  label: ReactNode;
  tip?: ReactNode;
  /** The `PickChip`s, in pick order. */
  chips: ReactNode[];
  /** Opens the catalogue; receives the button so a Popover can anchor to it. */
  onAdd: (anchor: HTMLElement) => void;
  addLabel?: string;
  /** Takes EVERY pick off the row at once. Without it,
   *  emptying a full row meant hunting each chip's ✕ — or opening the
   *  catalogue to find a "None" that only some rows have. Paired with Add in
   *  one button group, because they are the two ends of the same job. Rows
   *  that genuinely cannot be emptied simply omit it. */
  onClear?: () => void;
  /** What an empty row means, in words. */
  empty: ReactNode;
  disabled?: boolean;
  /** Why the row can do nothing — the anchor span catches the hover the
   *  disabled button itself swallows. */
  disabledReason?: ReactNode;
  /** Row-owned overlays (the catalogue Popover). */
  children?: ReactNode;
}) {
  const t = useT();
  const confirm = useConfirm();
  const filled = props.chips.length > 0;
  const label = props.addLabel ?? t("common.addPick");
  const add = (e: ReactMouseEvent<HTMLElement>) => props.onAdd(e.currentTarget);
  // A row whose label is a whole element cannot be quoted back in a sentence,
  // so the hovers speak of it generically.
  const rowName = typeof props.label === "string" ? props.label : t("common.thisRowMid");
  return (
    <FieldRow label={props.label} tip={props.tip}>
      {/* Loud while there is nothing else to do on this row, quiet once it
          carries data — written as two controls rather than a computed
          `variant`, because the theme owns what a Button looks like and a
          frameless inline Add IS a different control, not a restyled one.
          The clear ✕ rides ALONGSIDE it: adding and
          emptying are the two ends of one job, so they sit together rather
          than the second hiding inside the catalogue the first opens. */}
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Explainer wrap tip={props.disabled ? props.disabledReason : undefined}>
          {filled ? (
            <Button variant="text" disabled={props.disabled} onClick={add}>
              {label}
            </Button>
          ) : (
            <Button disabled={props.disabled} onClick={add}>
              {label}
            </Button>
          )}
        </Explainer>
        {/* Clearing a whole list ASKS, like every other big removal (the
            ConfirmProvider dialog) — taking ONE chip off with its own ✕ does
            not. Present only once there is something to clear, so an empty
            row keeps a single control. */}
        {props.onClear != null && filled && (
          <IconLabel
            label={t("common.clearAll")}
            detail={t("select.clearRowDetail", { row: rowName })}
          >
            <IconButton
              aria-label={t("select.clearRow", { row: rowName })}
              color="error"
              disabled={props.disabled}
              onClick={async () => {
                if (
                  await confirm({
                    title: t("select.clearRowTitle", { row: rowName }),
                    // No count: `chips` is what the row DRAWS, and callers
                    // derive it with filters that drop entries (an effect
                    // whose key left the catalogue, a tag since hidden)
                    // while `onClear` empties the stored list outright. A
                    // promise of "all 2 picks" that then removes three is
                    // worse than no number at all.
                    detail: t("select.clearRowConfirmDetail"),
                    action: t("common.clear"),
                  })
                )
                  props.onClear?.();
              }}
            >
              <BinIcon fontSize="small" />
            </IconButton>
          </IconLabel>
        )}
      </Stack>
      {props.chips.length > NAMED_PICKS ? (
        <HoverCard
          content={
            <InertPicksContext value={true}>
              <WrapRow>{props.chips}</WrapRow>
            </InertPicksContext>
          }
        >
          <Typography variant="hint" noWrap>
            {t("select.pickedCount", { count: props.chips.length })}
          </Typography>
        </HoverCard>
      ) : filled ? (
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            flex: 1,
            minWidth: 0,
            // Whole names over one line: side by side in a narrow card the
            // chips cut each other to "D… 60%".
            flexWrap: "wrap",
            // The chips' own floor is the last word: past it the strip
            // clips inside the card rather than spilling over its edge.
            overflow: "hidden",
          }}
        >
          {props.chips}
        </Stack>
      ) : (
        <Typography variant="hint">{props.empty}</Typography>
      )}
      {props.children}
    </FieldRow>
  );
}

// ---- layout primitives ----------------------------------------------------
// The standard rows, so pages never hand-roll gap/alignment numbers.

/** sx fragment: fill the parent's height (page-filling panels — the host
 *  keeps its size, an inner scroller owns the overflow). */
export const FILL_HEIGHT = { height: "100%", minHeight: 0 } as const;

/** sx fragment: take the remaining space of a filled column (the scroll
 *  viewport inside a FILL_HEIGHT host). */
export const FLEX_FILL = { flex: 1, minHeight: 0 } as const;

/** A raw `Dialog`'s `slotProps` for a plate as tall as what it holds:
 *  never below the browsing-dialog height, up to the
 *  window's, past which its body scrolls. The body takes `FLEX_FILL`. */
export const GROWING_DIALOG = { paper: { sx: { minHeight: CONTROLS.dialog.browseH } } } as const;

/** The nearest ancestor that scrolls — the page's own scroll area. */
export function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") return p;
  }
  return null;
}

/**
 * A LIST THAT ENDS AT THE WINDOW'S BOTTOM, then scrolls in its card (a
 * `calc(100vh - N)` cap is a guess at what sits above
 * the list, and was wrong by every card or padding the guess left out — the
 * card stopped short of the window, or ran past it).
 *
 * It MEASURES instead: the box's top within the page's scroll area, and what
 * its card still draws below it, and sizes the box to what is left of the
 * window. Re-measured whenever the page's content, the card's column or the
 * window changes size, so a card appearing above it (Now playing) shrinks it.
 * Fit or grow follows the page's layout, never the window's height: a card
 * alone across its page (a phone, a stacked column) grows and the page
 * scrolls; a card beside others fits, however short the window, down to
 * `fitScrollFloor`, so the page never scrolls as well (`docs/ui-rules.md`,
 * "One vertical scrollbar in a stack"). A part marked `data-scroll-flow`
 * is a flow at every size: its lists grow. `min` is what a list under a `cap`
 * keeps free.
 *
 * It TAKES that height from the start, empty or not (a list growing row by row
 * pushed the card under it away, every battle).
 * So it is the LAST card of its column: nothing below it has to move.
 *
 * `cap` makes the same room a CEILING instead: a list
 * that grows only when the user adds to it (the routine's legs) keeps its own
 * height, but never runs past the window — on a page with a fitted list, no
 * other card may give the whole page a scrollbar.
 *
 * `pinned`: it stands in a column that stays put while the page scrolls, so
 * how far the page is scrolled is no part of where it stands.
 */
export function FitScroll(props: {
  children: ReactNode;
  sx?: object;
  min?: number;
  cap?: boolean;
  pinned?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const min = props.min ?? CONTROLS.fitScrollMin;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const host = scrollParent(el);
    if (!host) return;
    const fit = () => {
      // A card across its page with other cards above or below it (a
      // stacked column): no box in a box — the list grows and the page
      // scrolls. A card alone in its column fits instead: it scrolls its
      // list under its head (`docs/ui-rules.md`, "A card alone in its
      // column").
      const card = el.closest(".MuiPaper-root") ?? el;
      const others = [...host.querySelectorAll("[data-card-head]")].some((h) => {
        const c = h.closest(".MuiPaper-root");
        return c != null && c !== card && !c.contains(card) && !card.contains(c);
      });
      // A part laid out as a flow (`data-scroll-flow`) grows at every size:
      // the page scrolls there.
      const grows =
        el.closest("[data-scroll-flow]") != null ||
        // A phone's page scrolls: a lone card's list grows there too.
        document.documentElement.hasAttribute(TOUCH_ATTR) ||
        (window.matchMedia(NARROW_QUERY).matches && others) ||
        (others && card.getBoundingClientRect().width >= 0.9 * host.clientWidth);
      // Its choice, named for the layout survey (gate Z: one owner per size
      // class).
      el.dataset.fit = "fit";
      const grow = () => {
        el.dataset.fit = "grow";
        el.style.overflowY = "visible";
        el.style.height = "";
        el.style.maxHeight = "";
      };
      el.style.marginBottom = "";
      el.style.paddingBottom = "";
      if (grows) return grow();
      el.style.overflowY = "";
      // Measured without its own last ceiling: a host as tall as what it
      // holds (Arena stats' tab box, until the window stops it) would
      // otherwise hand the box back the height it was given — stuck short
      // after the window grew, or a pixel less each round at a fractional
      // scale until it grew and began again. Its scroll stays where it was.
      const scrolled = el.scrollTop;
      el.style.maxHeight = "";
      const box = el.getBoundingClientRect();
      const area = host.getBoundingClientRect();
      const top = box.top - area.top + (props.pinned ? 0 : host.scrollTop);
      // Whatever the card draws below the box: its padding, a footer.
      const paper = el.closest(".MuiPaper-root");
      const below = paper ? paper.getBoundingClientRect().bottom - box.bottom : 0;
      // The page's gap at its foot, when the host keeps one (`SCROLL_END`):
      // its padding comes and goes as it scrolls, the gap does not.
      const hostStyle = getComputedStyle(host);
      const pad =
        parseFloat(hostStyle.getPropertyValue("--rm-end")) ||
        parseFloat(hostStyle.paddingBottom || "0");
      // A ceiling leaves the fitted lists under it in its column their least
      // room (Why this battle, three teams tall in a
      // Tag Team leg, pushed the battles under it past the window): each
      // one's `min`, what its card draws around it, and the gap above it.
      let reserve = 0;
      if (props.cap)
        for (const o of host.querySelectorAll<HTMLElement>("[data-fit-min]")) {
          const r = o.getBoundingClientRect();
          const oc = o.closest(".MuiPaper-root");
          if (o === el || !oc || r.top < box.bottom || r.right <= box.left || r.left >= box.right)
            continue;
          const c = oc.getBoundingClientRect();
          const prev = oc.previousElementSibling?.getBoundingClientRect().bottom ?? c.top;
          reserve += Number(o.dataset.fitMin) + (c.height - r.height) + (c.top - prev);
        }
      // Every length here in the layout's own fractions, never a whole
      // pixel: `clientHeight` rounds, and a host as tall as what it holds
      // (Arena stats' tab box) at a fractional scale handed the box a ceiling
      // a hair under its rows — a scrollbar over nothing to scroll, which
      // `scrollHeight` (rounded too) could not see. The host's room is its
      // height less its frame and a sideways bar (whole pixels both).
      const room = area.height - (host.offsetHeight - host.clientHeight);
      const left = room - top - below - pad - reserve;
      // A list that starts at the fold: the page scrolls to reach it anyway,
      // so it grows rather than scroll in a box that scrolls.
      if (left < CONTROLS.fitScrollFloor) return grow();
      // A ceiling always — a card hugs what it holds, never a
      // blank band under its last row.
      const max = left;
      el.style.maxHeight = `${max}px`;
      // The card is a scroll area (`cardScrollEnd`): with nothing of it
      // below the box, a box that scrolls reaches into the card's padding,
      // its bar down to the frame, and ends with that padding inside.
      // Whether it scrolls, read off the layout as well: the box's height
      // without a ceiling is what its rows take; `scrollHeight` (whole pixels,
      // it never says more than there is) only for a box its column holds
      // shorter.
      const cut = (ceiling: number) => box.height > ceiling || el.scrollHeight > el.clientHeight;
      if (paper && cut(max)) {
        const ps = getComputedStyle(paper);
        const cardPad = parseFloat(ps.paddingBottom);
        // Its height as laid out: a card that fills its column (a rail's
        // last card) holds the box lower than its ceiling.
        const h = Math.min(max, el.getBoundingClientRect().height);
        if (Math.abs(below - cardPad - parseFloat(ps.borderBottomWidth)) <= 1) {
          el.style.maxHeight = `${h + cardPad}px`;
          el.style.marginBottom = `${-cardPad}px`;
          // Rows that fit once the padding is room too: the gap gives way,
          // and nothing scrolls for it alone.
          if (cut(h + cardPad)) el.style.paddingBottom = `${cardPad}px`;
        }
      }
      el.scrollTop = scrolled;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    if (host.firstElementChild) ro.observe(host.firstElementChild);
    // The host's room: a host as tall as its content keeps its size when the
    // window grows, its parent does not.
    if (host.parentElement) ro.observe(host.parentElement);
    // The column the card stands in: a card above it shrinking may leave the
    // page's height as it was (a taller column beside it), not this column's.
    const column = el.closest(".MuiPaper-root")?.parentElement;
    if (column) ro.observe(column);
    return () => {
      ro.disconnect();
    };
  }, [min, props.cap, props.pinned]);
  return (
    <Box
      ref={ref}
      data-fit-min={props.cap ? undefined : min}
      sx={{
        overflowY: "auto",
        scrollbarGutter: "stable",
        minWidth: 0,
        ...SCROLL_OWN,
        ...props.sx,
      }}
    >
      {props.children}
    </Box>
  );
}

/**
 * CARDS THAT KEEP THE ROOM THEY ONCE TOOK (Now
 * playing grew a line with every battle and shrank between them, and the
 * cards under it jumped each time). Its content may grow; when it shrinks
 * back, the block keeps its tallest height, so what stands below it stays
 * put. A new width starts over (the content reflows); so does a new `key`.
 *
 * It stacks its children itself, and the kept room goes into the LAST one,
 * which stretches (kept below the cards, it read as a
 * gap between Why this battle and the battles under it).
 */
export function HoldHeight(props: { children: ReactNode; sx?: object }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const content = innerRef.current;
    if (!el || !content) return;
    let width = -1;
    let held = 0;
    const hold = () => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        held = 0;
      }
      // The content's own height, without the room it was stretched to.
      el.style.minHeight = "";
      held = Math.max(held, content.offsetHeight);
      el.style.minHeight = `${held}px`;
    };
    hold();
    const ro = new ResizeObserver(hold);
    ro.observe(el);
    ro.observe(content);
    return () => ro.disconnect();
  }, []);
  return (
    <Box ref={ref} sx={{ minWidth: 0, display: "flex", flexDirection: "column", ...props.sx }}>
      <Stack
        ref={innerRef}
        spacing={CONTROLS.gap.section}
        sx={{ flexGrow: 1, "& > :last-child": { flexGrow: 1 } }}
      >
        {props.children}
      </Stack>
    </Box>
  );
}

/** sx fragment: a block that contributes NO intrinsic width to its host but
 *  stretches to whatever width the host's other children set — long text
 *  then wraps inside the panel instead of widening it (the champ summary's
 *  identity lines under the map + stats). */
export const WRAP_TO_HOST = { width: 0, minWidth: "100%" } as const;

/** sx fragment: let a flex child SHRINK below its content so `noWrap` text
 *  truncates instead of pushing its row wider. Flex items default to
 *  min-width:auto — without this an over-long name blows out the layout. */
export const TRUNCATES = { minWidth: 0 } as const;

/** sx fragment: ONE line whose later items drop out when they do not fit
 *  beside the first, never squeezing it (the enemy's name, then her account
 *  power). They wrap to a second line, which is cut off. Its first child
 *  takes `TRUNCATES`, so it alone still cuts with an ellipsis. */
export const ONE_LINE_DROPS = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  columnGap: 1,
  maxHeight: "1lh",
  overflow: "hidden",
  minWidth: 0,
} as const;

/** sx fragment: ONE line, cut with an ellipsis. `TRUNCATES` only PERMITS a
 *  flex child to shrink; this is what actually clips, and it is a separate
 *  fragment because the two are needed together about as often as apart.
 *
 *  `display: block` is load-bearing, not decoration: an INLINE box ignores
 *  both `width` and `overflow`, so the rules below have nothing to clip
 *  against and the text simply grows — which is how the battle picker's
 *  label wrapped to three lines and stood the whole toolbar up with it. */
export const ELLIPSES = {
  display: "block",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

/**
 * A name that FALLS BACK before it truncates: the full
 * name where it fits, the short name where only that fits, and an ellipsis
 * only when even the short name is too long. A champion card is a fixed box
 * and a hover plate is as wide as its body — "Siegfrund the Nephilim +2"
 * cut to "Siegfrund the Ne…" reads worse than the "Siegfrund" the game
 * itself falls back to.
 *
 * There is no render-time answer to "does it fit", so it is measured: an
 * invisible probe carries the full name at the element's own type, and a
 * ResizeObserver re-reads it whenever the host changes width, so a widened
 * host gets the full name back. The visible text is the one that fits;
 * `noWrap` supplies the ellipsis for the last resort.
 *
 * Give the element room to be narrow (`TRUNCATES` / `WRAP_TO_HOST` on it or
 * its host) — an element free to grow to its content never overflows and so
 * never falls back.
 */
export function FitName({
  name,
  short,
  suffix = "",
  sx,
}: {
  /** The full name. */
  name: string;
  /** The shorter form to fall back to; absent or equal = no fallback,
   *  straight to the ellipsis. */
  short?: string | null;
  /** Appended to WHICHEVER form shows (" +2" empowerment). */
  suffix?: string;
  /** Layout only (a weight, a colour) — the text ROLE is `body`, a name's. */
  sx?: React.ComponentProps<typeof Typography>["sx"];
}) {
  // The measured node in STATE: unrolling it re-parents it under a plate's
  // anchor, which hands over a NEW node, and the observer must follow it.
  const [el, setEl] = useState<HTMLElement | null>(null);
  const probeRef = useRef<HTMLElement | null>(null);
  const [fits, setFits] = useState(true);
  // Inside a hover plate the name is read WHOLE and wraps
  // — no short form, no ellipsis.
  const inPlate = useInPlate();
  useEffect(() => {
    const probe = probeRef.current;
    // No probe = nothing to fall back to; the ellipsis alone answers.
    if (!el || !probe) return;
    const measure = () => {
      // Nothing laid out yet: a width of 0 would fall back for no reason and
      // the observer fires again once the host has a real width.
      if (el.clientWidth <= 0) return;
      // Sub-pixel text widths round either way; a hair over still fits.
      setFits(probe.offsetWidth <= el.clientWidth + 1);
    };
    // Not "state adjusted on a prop change": this MEASURES the laid-out
    // probe, which exists only after the commit — there is no render-time
    // answer to "does it fit".
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, name, suffix, short]);
  // The suffix is glued to the name's last word: a wrapping name ("+2" in a
  // hover plate) must not leave it alone on a line of its own.
  const glued = suffix.replace(/^ /, " ");
  const full = `${name}${glued}`;
  const fallback = !inPlate && short && short !== name ? `${short}${glued}` : null;
  return (
    // The hover unrolls the FULL name — armed while it is cut AND while the
    // short form stands in for it.
    <MeasuredHover label={full} shortened={!fits && fallback != null}>
      {(hoverRef) => (
        <Typography
          ref={(node: HTMLElement | null) => {
            if (node != null) setEl(node);
            hoverRef(node);
          }}
          variant="body"
          noWrap={!inPlate}
          sx={{ position: "relative", ...TRUNCATES, ...(sx as object) }}
        >
          {fits || !fallback ? full : fallback}
          {/* The probe: the full name at the same type, laid out but unseen and
          out of flow, so its width is the answer and it costs no room. Only
          where there IS a fallback — with none, the element's own ellipsis
          is the whole behaviour and a probe would be dead weight. */}
          {fallback && (
            <Box
              ref={probeRef}
              component="span"
              aria-hidden
              sx={{
                position: "absolute",
                left: 0,
                top: 0,
                visibility: "hidden",
                whiteSpace: "nowrap",
                pointerEvents: "none",
              }}
            >
              {full}
            </Box>
          )}
        </Typography>
      )}
    </MeasuredHover>
  );
}

/** sx fragment: how an UNNAMED team's name reads wherever it shows — italic
 *  and quiet, the way a document with no title is listed. One look, so the
 *  Teams page's rail and the Optimizer's picker agree. */
export const UNNAMED_TEXT = { fontStyle: "italic", color: "text.secondary" } as const;

/**
 * ONE tag option for a Select — the dot and the label on a single line.
 *
 * A row Stack rather than ListItemIcon/ListItemText, because MUI renders the
 * SELECTED value by cloning the chosen MenuItem's children outside the list:
 * the list-item pair then lays out as blocks and stacks the name under its
 * colour in the closed field. Shared so the Settings
 * auto-tag picker and a team plan's tag picker cannot drift — the fix
 * had been pasted into both.
 *
 * Returned as a MenuItem ELEMENT: MUI's Select needs its options as direct
 * children, so a wrapper component would break value matching.
 */
export function tagOption(tag: { id: number; label: string; color: string }) {
  return (
    <MenuItem key={tag.id} value={tag.id} dense>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <ColorDot color={tag.color} />
        <span>{tag.label}</span>
      </Stack>
    </MenuItem>
  );
}

/**
 * A header dropdown button that occupies a FIXED slot: the saved-config
 * button, the run-history button, the team picker.
 *
 * All three name something whose label changes length with the subject (a
 * team called "CB" and one called "Clan Boss Unkillable Nuker" measured 85px
 * and 326px), so the slot is stated rather than measured — otherwise every
 * control to the right of it moves whenever the subject does.
 *
 * The geometry that makes that work is one unit, not three coincidences:
 * the width, the left-packed content, and the caret PINNED to the right edge
 * with `ml: auto` so it does not drift in behind an ellipsed label. It was
 * spelled out at four call sites across three files; a future MUI class
 * rename or a change of how the caret is pinned would have had to find all
 * four.
 *
 * `gap` is the call site's, because what sits beside the label differs (a
 * colour dot, a reserved dot slot, a bare icon).
 */
export function slotButtonSx(width: number, gap?: number) {
  return {
    width,
    justifyContent: "flex-start",
    ...(gap != null ? { gap } : null),
    "& > .MuiButton-endIcon": { ml: "auto" },
  } as const;
}

/**
 * A slot control that LOOKS like one button but holds two things that both
 * take a press — the Optimizer's subject button, whose face strip switches
 * member while the rest of it opens the picker.
 *
 * It exists because a button inside a button is invalid HTML: the frame
 * cannot be a `Button`, so it is a Box wearing a button's own outline, and
 * its pressable halves are siblings inside it. The outline is MUI's outlined
 * Button, said once here rather than copied at a call site — `check:ui`
 * would fail the copy, and rightly.
 *
 * `subjectOpenerSx` is the half that fills whatever the other half leaves.
 */
export function subjectFrameSx() {
  return {
    display: "flex",
    alignItems: "center",
    gap: CONTROLS.gap.toolbar,
    px: CONTROLS.pad.dense,
    flex: "0 0 auto",
    minWidth: 0,
    border: 1,
    borderColor: "divider",
    borderRadius: 1,
    // The form square is glued to the right edge, so that corner is squared
    // and the two borders overlap into one.
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  } as const;
}

/** The opening half of a `subjectFrameSx` control: takes the room the other
 *  half leaves, and keeps its caret pinned right the way a slot button's is. */
export function subjectOpenerSx() {
  return {
    display: "flex",
    alignItems: "center",
    gap: CONTROLS.gap.toolbar,
    flex: 1,
    minWidth: 0,
    height: "100%",
    textAlign: "left",
  } as const;
}

/** A menu row that is one VALUE of a list — an aim, a count, a group, a
 *  preset — rather than a verb: a radio, filled on the one in force. Its
 *  icon column, so the values line up with the verbs around them. */
export function PickMark(props: { on: boolean }) {
  return props.on ? <RadioButtonCheckedRounded /> : <RadioButtonUncheckedRounded />;
}

/**
 * THE RESERVE MARK — "send this into the queue, reserving"
 * (the padlock became a calculator).
 *
 * An arrow entering a calculator. The mark was an arrow entering a PADLOCK
 * while the queue's gear reserve was called a lock; the padlock means a
 * LOCKED TEAM and the history's pinned run, and in the run queue a row whose
 * build stays while a rerun press is pointed at (`StateMark`'s `aim`). It
 * is still not this verb, which moved to the optimizer's own emblem.
 *
 * The distinction it draws is unchanged: a STATE mark says "this is so",
 * this is a MOVE — the press that puts a subject INTO the queue. The
 * calculator alone (`CalculateOutlined`) is the state, in a row's corner;
 * the arrow is the verb. Direction is what a state mark cannot have, which
 * is why the pair reads without a label.
 *
 * Square like every icon, so it lines up with the rows around it in a menu.
 */
export function ReserveMark() {
  return (
    <SvgIcon fontSize="small">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M1.8 12h5.4M4.6 9 7.6 12l-3 3"
      />
      {/* The calculator: a rounded case, a display, and two rows of keys. */}
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinejoin="round"
        d="M12.6 3h7.6a1.8 1.8 0 0 1 1.8 1.8v14.4a1.8 1.8 0 0 1-1.8 1.8h-7.6a1.8 1.8 0 0 1-1.8-1.8V4.8A1.8 1.8 0 0 1 12.6 3Z"
      />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinecap="round"
        d="M14.2 7.4h4.4"
      />
      <g fill="currentColor">
        <circle cx="14.4" cy="12.2" r="1.35" />
        <circle cx="18.4" cy="12.2" r="1.35" />
        <circle cx="14.4" cy="16.4" r="1.35" />
        <circle cx="18.4" cy="16.4" r="1.35" />
      </g>
    </SvgIcon>
  );
}

/**
 * THE RERUN-FROM MARK — "run again from here" (optimizer rework):
 * the replay arrow with a pointer under it, "this and everything below". Square like every row glyph, so a column
 * of them lines up with the equip hanger and the bin; the plain replay arrow
 * (`ReplayRounded`) stays "run only this one". One glyph, one meaning, on a
 * team header and on a member row alike.
 */
export function RerunFromMark(props: Pick<SvgIconProps, "fontSize" | "sx">) {
  return (
    <SvgIcon fontSize={props.fontSize ?? "small"} sx={props.sx}>
      {/* The replay arrow, shrunk and lifted to make room, and a solid
          pointer under it: "from here, downward". */}
      <path
        transform="translate(2.9 -0.4) scale(0.76)"
        d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"
      />
      <path d="M8.2 18.6h7.6L12 23z" />
    </SvgIcon>
  );
}

/** THE OPTIMIZE MARK — the Optimizer page's own glyph, worn by every press
 *  that sends something there (a verb is found by its
 *  icon before its word is read). Queueing wears `ReserveMark`. */
export function OptimizeMark(props: { fontSize?: "small" | "inherit" }) {
  return <MenuIcon of="optimize" fontSize={props.fontSize ?? "small"} />;
}

/**
 * THE DRIVE MARKS — "the plan steers the live game".
 *
 * A steering wheel, so a press that makes the GAME cast never wears the ▶
 * that Play (a fight started, energy spent) and play-ahead (nothing touched)
 * wore beside it: one glyph per consequence. The one-turn press is the same
 * wheel with a "1" in the quarter its rim leaves open.
 */
function WheelMark(props: { fontSize?: "small" | "inherit"; children: ReactNode }) {
  return (
    <SvgIcon fontSize={props.fontSize ?? "small"}>
      <g fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
        {props.children}
        {/* The hub and its three spokes, the same on both wheels. */}
        <circle cx="12" cy="12" r="2.2" />
        <path d="M3.5 12h6.3M14.2 12h6.3M12 14.2v6.3" />
      </g>
    </SvgIcon>
  );
}

export function DriveMark(props: { fontSize?: "small" | "inherit" }) {
  return (
    <WheelMark fontSize={props.fontSize}>
      <circle cx="12" cy="12" r="8.5" />
    </WheelMark>
  );
}

export function DriveOnceMark(props: { fontSize?: "small" | "inherit" }) {
  return (
    <WheelMark fontSize={props.fontSize}>
      <path d="M12 3.5A8.5 8.5 0 1 0 20.5 12" />
      <path strokeLinejoin="round" d="M16.6 5.2 18.6 3.6V10" />
    </WheelMark>
  );
}

/** THE AUTO MARK — a circled A on the lower-right corner of the face it sits
 *  over (its parent is `position: relative`): the game played the turn on
 *  its own Auto because the plan had nothing to say. */
export function AutoMark(props: { label?: string }) {
  return (
    <SvgIcon
      // Named, not decoration: MUI hides an icon from readers unless told.
      aria-hidden={false}
      role="img"
      aria-label={plainName(props.label)}
      sx={{
        position: "absolute",
        right: -CONTROLS.moves.autoMark / 2,
        bottom: -1,
        fontSize: CONTROLS.moves.autoMark,
        color: "text.secondary",
        bgcolor: "background.paper",
        borderRadius: "50%",
      }}
    >
      <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth={2} />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8 17 12 7l4 10M9.4 13.6h5.2"
      />
    </SvgIcon>
  );
}

/**
 * THE PLAY-AHEAD MARK — the fight played on in the shadow, where nothing is
 * spent. A ▶ drawn in dashes: the same fight, not the
 * real one, so it never reads as Play's solid triangle.
 */
export function AheadMark(props: { fontSize?: "small" | "inherit"; sx?: SvgIconProps["sx"] }) {
  return (
    <SvgIcon fontSize={props.fontSize ?? "small"} sx={props.sx}>
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeDasharray="3.4 2.2"
        strokeLinejoin="round"
        d="M7.5 5.6v12.8L17.6 12Z"
      />
    </SvgIcon>
  );
}

/**
 * THE RUN CONTROL — the press and its caret, drawn as ONE segmented control.
 *
 * They are two `Button`s, not a `ToggleButtonGroup`: nothing here is a
 * SELECTION — the press commits and the caret opens a menu — and a toggle
 * group would promise a state that neither half holds. What the user asked
 * for is the segmented LOOK, and that is what this is: the seam between them
 * is a single shared hairline, the outer corners are the theme's, and the
 * inner ones are square, so the pair reads as one control split in two rather
 * than as two buttons that happen to touch.
 */
export function runGroupSx() {
  return {
    display: "flex",
    alignItems: "stretch",
    // The pair is ONE control, so it takes one radius and clips its halves
    // to it — otherwise the primary's own corners show through the seam.
    borderRadius: 1,
    overflow: "hidden",
  } as const;
}

/**
 * The press half: fills the row, square inner corner, hairline seam — and the
 * geometry of THE run press's mark (lock mark).
 *
 * The label is a champion or team NAME, so it is one line and ellipses — and
 * a LEADING mark would be shoved around by it, which is fatal for the one
 * thing the user aims at. The mark is pinned to the TRAILING edge instead:
 * the same pixel whenever it is there, found by position before a word is
 * read. That is the same trick, for the same stated reason, that
 * `slotButtonSx` plays on the header dropdowns' caret.
 *
 * With a mark the label packs LEFT so the two never collide. Without one
 * (`marked` false — the press is the loose form) the label centres like any
 * other button: there is no sibling press to align a reserved gap to any
 * more, and an empty reserved box just reads as a button drawn off-centre.
 */
export function runPressSx(marked: boolean) {
  return {
    flex: 1,
    minWidth: 0,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    // The seam belongs to the group, drawn once — a border on both halves
    // would render two hairlines side by side.
    borderRight: 0,
    ...(marked
      ? { justifyContent: "flex-start", "& > .MuiButton-endIcon": { ml: "auto" } }
      : { justifyContent: "center" }),
  } as const;
}

/** The fixed narrow slot a GLYPH segment of a run control sits in — the
 *  caret's, and the Drive group's one-turn wheel's. */
const GLYPH_SLOT_SX = {
  minWidth: CONTROLS.caretSlot,
  width: CONTROLS.caretSlot,
  flex: "0 0 auto",
  px: 0,
} as const;

/** The FIRST segment of a run group when it is a glyph (the Drive group's
 *  one-turn wheel): the caret's slot, its own outer corner, and no right
 *  border — the next segment's left border is the seam. */
export function runLeadSx() {
  return {
    ...GLYPH_SLOT_SX,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    borderRight: 0,
  } as const;
}

/** A WORDED segment between two others of a FILLED group (the Drive
 *  group's press, which names its stop): square both sides, its left border
 *  the paper-coloured seam `runCaretSx` draws too, its words on one line. */
export function runMiddleSx() {
  return {
    flex: "0 0 auto",
    borderRadius: 0,
    borderRight: 0,
    borderLeft: "1px solid",
    borderLeftColor: "background.paper",
    whiteSpace: "nowrap",
  } as const;
}

/** A glyph segment of the run control that is not its last: the caret's slot
 *  and seam, square on both sides — the group clips the outer corners. */
export function runSegmentSx() {
  return { ...runCaretSx(), borderRadius: 0 } as const;
}

/**
 * The caret half: a fixed narrow slot, square inner corner, and the SEAM.
 * Without a visible divide the two halves composite into one lozenge and the
 * caret stops reading as its own target — the seam is the whole reason a
 * segmented control looks segmented.
 *
 * `dead` is the case where the press AND every alternative behind the caret
 * refuse. The caret must then LOOK as spent as the
 * press beside it — a live caret welded to a faded press reads as "the menu
 * has something for you", which is exactly the promise it cannot keep — but
 * it must still OPEN, because the menu is where each refusal says why. So the
 * disabled paint is borrowed rather than the `disabled` prop set: a truly
 * disabled button swallows the press and the reasons stay unreachable.
 */
export function runCaretSx(dead = false) {
  return {
    ...GLYPH_SLOT_SX,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    borderLeft: "1px solid",
    borderLeftColor: "background.paper",
    // The same two properties `variant="primary"`'s own `&.Mui-disabled`
    // sets, stated here for a button that is not disabled — one look, and it
    // follows the theme's token if that fill is ever retuned. The hover is
    // dropped with it: a fill that lights up is the one thing that would give
    // the paint away.
    ...(dead
      ? {
          color: "text.disabled",
          backgroundColor: `rgba(var(--mui-palette-primary-mainChannel) / ${CONTROLS.primaryDisabledFill})`,
          borderColor: "transparent",
          borderLeftColor: "background.paper",
          "&:hover": {
            backgroundColor: `rgba(var(--mui-palette-primary-mainChannel) / ${CONTROLS.primaryDisabledFill})`,
          },
        }
      : {}),
  } as const;
}

/** sx fragment: TRUNCATES for a child that should also take the free space
 *  (a name column beside fixed-width trailing controls). */
export const FLEX_TRUNCATES = { flex: 1, minWidth: 0 } as const;

/** From this many rows on, a pick list grows a filter box on top — a thousand
 *  rows are not something to scroll; a handful are not something to filter.
 *  ONE threshold, so the run history and the fight seed do not disagree about
 *  when a list is long. */
export const FILTER_FROM = 8;

/** sx fragment: the RESERVED cell a row's champion faces sit in, whether it
 *  carries one or the full `TEAM_FACES` six.
 *
 *  Stated rather than left to the faces, because these lists mix row sizes: a
 *  five-champion arena team above a single-champion campaign fight let the
 *  narrow row's outcome and name start 80px left of the wide one's, and
 *  nothing lined up. Reserving it makes every column
 *  begin at one x, and a short row leaves the tail of its strip empty. */
const FACE_SLOT = {
  mr: CONTROLS.gap.toolbar,
  width: CONTROLS.historyFaceStrip,
  // In a narrow window the cell GIVES UP its empty left part before the name
  // shrinks: it shrinks first and hardest, down to the
  // faces it actually draws. At full width nothing is short and every name
  // still begins at one x. INSIDE A MENU this floor does not hold — MUI's
  // MenuItem sets its icon cell's `minWidth` with a stronger selector — so a
  // strip that must never be cut there overlaps instead (`FitFaceStrip`, the
  // fight rows' team).
  minWidth: "min-content",
  flex: `0 ${CONTROLS.pickRow.faceShrink} auto`,
  // The faces sit FLUSH AGAINST THE NAME. The cell keeps its six-face width
  // so every name down a mixed list begins at one x, but what it holds is
  // right-aligned: a single portrait sits beside its name, and a full strip
  // grows leftward from there. Left-aligned, a champion row showed one face
  // and then a 130px hole before the name; the same
  // space at the LEFT edge reads as indent.
  display: "flex",
  justifyContent: "flex-end",
} as const;

/** sx fragment: the "+N" CORNER CHIP a face strip lays on its last portrait
 *  — the champions it had no room to draw. Pinned to that corner, opaque
 *  over the art and outlined against the portrait's own frame, so it reads
 *  as a chip laid ON the picture rather than a hole cut in it.
 *
 *  Deliberately smaller than a `CountBadge`: that one is 18px tall with room
 *  for a word, and "+293" in it spanned two faces across their middles.
 *  The strip positions it; this is only its look, which
 *  the skin owns like every other. */
export const FACE_MORE_CHIP = {
  position: "absolute",
  right: CONTROLS.historyFaceMore.inset,
  // The bottom corner is the copy's number (`copyBadge.tsx`).
  top: CONTROLS.historyFaceMore.inset,
  zIndex: 1,
  px: CONTROLS.historyFaceMore.padX,
  borderRadius: CONTROLS.microRadius,
  fontSize: CONTROLS.historyFaceMore.font,
  lineHeight: CONTROLS.historyFaceMore.lineHeight,
  ...TABULAR,
  whiteSpace: "nowrap",
  bgcolor: "background.paper",
  border: 1,
  borderColor: "divider",
  color: "text.secondary",
  cursor: "help",
} as const;

/** sx fragment: a pick row's NAME track. It has a real basis (`nameFloor`)
 *  so that, when the row is short of width, the faces beside it — which
 *  shrink `faceShrink` times harder — give up their empty space first. */
const NAME_TRACK = {
  flex: `1 1 ${CONTROLS.pickRow.nameFloor}px`,
  minWidth: 0,
} as const;

/** A mark cell as wide as its glyph and nothing more, level with the NAME line
 *  (the first line), not the row's middle. `MenuItem` sets its icon cell's
 *  `minWidth` with a stronger selector, hence the tripled class. The row's own
 *  gap is the room between glyph and name. */
const COMPACT_MARK_SLOT = {
  minWidth: 0,
  width: "auto",
  flex: "0 0 auto",
  alignSelf: "flex-start",
  mt: CONTROLS.pickRow.padY,
  "&&&": { minWidth: 0 },
} as const;

/** sx fragment: the leading cell for a row whose mark is ONE small thing — a
 *  `ColorDot`, a saved filter's glyph. It sizes to what it holds.
 *
 *  The strip above reserves room for six portraits so that PORTRAIT rows line
 *  up with each other; spending it on a 10px dot left a team menu with 104px
 *  of empty gutter before every name, which is not a column lining up with
 *  anything — it is a hole. A list is internally
 *  consistent either way: the rows of one menu carry the same kind of mark. */
export const MARK_SLOT = {
  mr: CONTROLS.gap.toolbar,
  minWidth: 0,
  width: "auto",
  flex: "0 0 auto",
} as const;

/** sx fragment: a `wide` NUMBER-FIELD's width, for a sibling control that
 *  has to line up with one — a Select or a text field in the same column as
 *  `wide` `NumberField`s (Settings → Common targets). Named here so a column
 *  of controls stays one width without page code restating the token. */
export const NUMBER_FIELD_WIDTH = { width: CONTROLS.numberField.wide } as const;

// ───────────────────────────────────────────────────────────────────────────
// Picking a saved thing
//
// Run history, past battles, the fight archive, saved configs, saved panel
// presets, teams, starred enemies, saved filters, accounts — every one of
// these answers ONE question: which saved thing? They had grown twelve
// hand-built rows between them, four spellings of a date, and ids on screen
// where a name belonged ("misaligned and ugly and
// provide useless data with non plain text").
//
// So there is one row (`PickMenuRow`) and one container (`PickMenu`), and a
// surface hands them rows rather than assembling `ListItemText` itself. The
// guard in `scripts/check-ui-tokens.mjs` keeps it that way: `ListItemText`,
// `ListItemIcon` and `ListSubheader` are importable HERE and nowhere else.
// ───────────────────────────────────────────────────────────────────────────

/** How long ago, in one short word — "today", "3d", "5w", "4mo", "2y". For
 *  a mark too small for a date (the Last used mark); the exact moment goes
 *  in its hover through `WhenTip`. */
export function whenAge(t: TranslateFn, ms: number, nowMs: number): string {
  const days = Math.floor(Math.max(0, nowMs - ms) / DAY_MS);
  if (days < 1) return t("when.ageTodayMid");
  if (days < 14) return t("when.ageDays", { n: days });
  if (days < 60) return t("when.ageWeeks", { n: Math.floor(days / 7) });
  if (days < 365) return t("when.ageMonths", { n: Math.floor(days / 30) });
  return t("when.ageYears", { n: Math.floor(days / 365) });
}

/** The exact moment, spelled out — a row's hover, where the evidence goes.
 *
 *  Split from `whenLabel` because it needs NO clock: an absolute stamp is the
 *  same whenever it is read, so a surface that only wants the hover does not
 *  have to freeze a `nowMs` (and must not call `Date.now()` in a render to
 *  invent one — that is impure, and the lint rightly refuses it). */
export function whenStamp(t: TranslateFn, ms: number): string {
  if (!ms) return t("when.neverMid");
  return new Date(ms).toLocaleString(timeLocale(), STAMP_PARTS);
}

/** The parts of an absolute stamp — `whenStamp`'s, and `WhenTip`'s full
 *  line, which adds the seconds and the zone. */
const STAMP_PARTS = {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
} as const satisfies Intl.DateTimeFormatOptions;

/** A day of the week, Sunday 0 .. Saturday 6, short, in the app's language as
 *  `whenDate` — the one voice for a weekday. */
export function weekdayLabel(day: number): string {
  // The first of January 2023 was a Sunday.
  return new Intl.DateTimeFormat(timeLocale(), { weekday: "short", timeZone: "UTC" }).format(
    Date.UTC(2023, 0, 1 + day),
  );
}

/** The day a week starts on, Sunday 0 .. Saturday 6, where the date words'
 *  locale starts it (`timeLocale`: the language, or the region Settings'
 *  Clock picks; Germany: Monday, the US: Sunday), so the week moves with the
 *  date words. The engine's own week data (`Intl.Locale` `getWeekInfo`, once
 *  the `weekInfo` getter); an engine without either starts on Sunday. */
function firstWeekday(): number {
  const loc = new Intl.Locale(timeLocale()) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  // firstDay is 1 Monday .. 7 Sunday.
  return ((loc.getWeekInfo?.() ?? loc.weekInfo)?.firstDay ?? 7) % 7;
}

/** A month and its year — "November 2026" — in the app's language, as a
 *  calendar's heading names its page. `ms` is any instant of the month, UTC. */
export function monthLabel(ms: number): string {
  return new Intl.DateTimeFormat(timeLocale(), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(ms);
}

/** The first instant of the month `by` months from `ms`'s, UTC (0: its own). */
const monthStep = (ms: number, by: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1);
};

/**
 * A MONTH CALENDAR TO PICK A DAY FROM ("a proper
 * calendar, where a day with an entry is clickable"). Days are GAME days —
 * each starts at midnight UTC — keyed by that instant. A day in `days` is a
 * button, its line (what it holds) in the hover; every other day stands
 * dimmed and does nothing. `value` is ringed. The arrows page through the
 * months, as far as there are days.
 */
export function DayCalendar(props: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  /** The days that can be picked, by their first instant, each with the
   *  line its hover shows. */
  days: ReadonlyMap<number, string>;
  value: number;
  onPick: (dayMs: number) => void;
  label: string;
}) {
  return (
    <Popover
      open={props.anchorEl != null}
      anchorEl={props.anchorEl}
      onClose={props.onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
      slotProps={{ paper: { "aria-label": plainName(props.label), sx: { p: CONTROLS.pad.box } } }}
    >
      {/* Mounted only while open, so each opening starts on the day shown. */}
      <DayCalendarBody days={props.days} value={props.value} onPick={props.onPick} />
    </Popover>
  );
}

function DayCalendarBody(props: {
  days: ReadonlyMap<number, string>;
  value: number;
  onPick: (dayMs: number) => void;
}) {
  const t = useT();
  const nowMs = useNowMs();
  const [month, setMonth] = useState(() => monthStep(props.value, 0));
  const known = [...props.days.keys()];
  const first = known.length ? monthStep(Math.min(...known), 0) : month;
  const last = known.length ? monthStep(Math.max(...known), 0) : month;
  const weekStart = firstWeekday();
  const lead = (new Date(month).getUTCDay() - weekStart + 7) % 7;
  const count = (monthStep(month, 1) - month) / DAY_MS;
  const cell = CONTROLS.calendar.cell;
  const arrow = (by: -1 | 1, label: string, dead: boolean, icon: ReactNode) => (
    <IconLabel label={label}>
      <IconButton
        aria-label={plainName(label)}
        disabled={dead}
        onClick={() => setMonth(monthStep(month, by))}
      >
        {icon}
      </IconButton>
    </IconLabel>
  );
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
        {arrow(
          -1,
          t("calendar.monthBefore"),
          month <= first,
          <ChevronLeftRounded fontSize="small" />,
        )}
        <Typography variant="label" sx={{ flex: 1, textAlign: "center" }}>
          {monthLabel(month)}
        </Typography>
        {arrow(
          1,
          t("calendar.monthAfter"),
          month >= last,
          <ChevronRightRounded fontSize="small" />,
        )}
      </Stack>
      <Box
        role="grid"
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(7, ${cell}px)`,
          gridAutoRows: `${cell}px`,
          gap: CONTROLS.gap.wrap,
          justifyContent: "center",
          alignItems: "center",
          justifyItems: "center",
        }}
      >
        {[0, 1, 2, 3, 4, 5, 6].map((d) => (
          <Typography key={`h${d}`} variant="hint" sx={{ color: "text.secondary" }}>
            {weekdayLabel((weekStart + d) % 7)}
          </Typography>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <Box key={`b${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = month + i * DAY_MS;
          const line = props.days.get(day);
          const on = day === props.value;
          const ring = on
            ? { outline: CONTROLS.focusRing, outlineStyle: "solid", outlineColor: "primary.main" }
            : {};
          return line == null ? (
            <Typography
              key={day}
              variant="hint"
              sx={{ color: "text.disabled", opacity: CONTROLS.dimmedOpacity, ...ring }}
            >
              {i + 1}
            </Typography>
          ) : (
            <IconLabel key={day} label={whenGameDay(t, day, nowMs)} detail={line}>
              <ButtonBase
                aria-label={`${i + 1}`}
                aria-pressed={on}
                onClick={() => props.onPick(day)}
                sx={{
                  width: cell,
                  height: cell,
                  borderRadius: CONTROLS.microRadius,
                  bgcolor: on ? "primary.main" : "action.selected",
                  color: on ? "primary.contrastText" : "text.primary",
                  "&:hover": { bgcolor: on ? "primary.dark" : "action.hover" },
                  ...ring,
                }}
              >
                <Typography variant="body">{i + 1}</Typography>
              </ButtonBase>
            </IconLabel>
          );
        })}
      </Box>
    </Stack>
  );
}

/**
 * When something happened, in the one voice the whole app uses.
 *
 * There were five: `ageOf` (run history), `fightDay`/`fightTime` (the seed
 * menu), `savedLabel` (the config menu), `when` (the backup card) and a bare
 * `toLocaleDateString() + toLocaleTimeString()` (the fight archive), so the
 * same instant read five ways depending on which list you opened.
 *
 * Today is the CLOCK ("11:40"), yesterday says so, and anything older is a
 * date — a run from March needs its date, not "173 days ago". Compared as
 * CALENDAR days (each date's own local midnight) rather than by dividing a
 * millisecond span: a DST changeover makes a local day 23 or 25 hours long,
 * and the division then reads yesterday morning as two days old.
 *
 * `full` is the same instant spelled out, for the row's hover — the exact
 * stamp is evidence and belongs there, not in the column.
 */
export function whenLabel(
  t: TranslateFn,
  ms: number,
  nowMs: number,
): { short: string; full: string } {
  if (!ms) return { short: t("when.neverMid"), full: t("when.neverMid") };
  const full = whenStamp(t, ms);
  const day = calendarDay(ms, nowMs);
  if (day === "today") return { short: whenClock(ms), full };
  // Yesterday says the DAY and not the clock: "yesterday 12:00 PM" does not
  // fit a column at the hint size and ellipsed to "yesterday 12:00…", which
  // spends the width on the half nobody needed. Which day it was is the
  // distinguishing fact here; the exact minute is in the row's hover.
  if (day === "yesterday") return { short: t("when.yesterdayMid"), full };
  return { short: whenDate(ms, nowMs), full };
}

/**
 * ONE clock for one render pass, taken at mount.
 *
 * `whenLabel` takes its `nowMs` rather than reading the system clock because a
 * list must not disagree with itself about which day is today — two rows
 * either side of a midnight tick would say "23:58" and "yesterday" for
 * moments a minute apart. This is where a surface gets that value: reading
 * `Date.now()` in a render is impure (React may render twice and get two
 * answers), and a default parameter that reads it is the same impurity with
 * the call site's name on it.
 *
 * Deliberately NOT ticking: a menu is open for seconds, and a re-render per
 * second down a list of a thousand rows buys nothing a reopen does not.
 */
export function useNowMs(): number {
  const [nowMs] = useState(() => Date.now());
  return nowMs;
}

/** A clock re-taken just after each local midnight — for a host that stays up
 *  for hours and shows a `whenLabel` (the header's sync pill). Between
 *  midnights the value does not move: `whenLabel` only asks which DAY now is,
 *  so a finer tick buys nothing. A timer that fires late (the machine slept)
 *  still re-takes the clock when it fires. */
export function useDayNowMs(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const next = new Date(nowMs);
    next.setHours(24, 0, 1, 0);
    const timer = setTimeout(() => setNowMs(Date.now()), next.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [nowMs]);
  return nowMs;
}

/** A clock that TICKS each second while `on` — for a card whose time moves
 *  between its own redraws (a run's elapsed time, a battle's clock). Off, it
 *  keeps its last value, so a finished record keeps its final numbers. */
export function useTickingNowMs(on: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return nowMs;
}

/**
 * ONE clock, restamped each time a list is OPENED — `useNowMs` for a host
 * that outlives the menu it draws.
 *
 * `useNowMs` takes its value at mount and never moves, which is right for a
 * menu that mounts per opening: the reopen IS the refresh. But a page-lifetime
 * host (the config bar, the saved-filters cluster) mounts once and keeps that
 * clock for as long as the page is open, so leaving the Optimizer up across
 * midnight left a config saved at 23:50 rendering "23:50" — which the column's
 * contract reads as TODAY — instead of falling back to its date. Exactly the
 * disagreement about which day is today that passing `nowMs` exists to stop.
 *
 * `stamp` goes on whatever opens the list; the value is stable for the whole
 * pass, so the rows still agree with each other.
 */
export function useNowOnOpen(): { nowMs: number; stamp: () => void } {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const stamp = useCallback(() => setNowMs(Date.now()), []);
  return { nowMs, stamp };
}

/** How long AGO, exact: `3d 4h 12m 5s`, the leading
 *  units only once they are not zero — `12m 5s`, `5s`. The hover's line;
 *  a list's column says it shorter (`whenAge`). */
export function ageLabel(t: TranslateFn, ms: number): string {
  const { hours, m, s } = clockParts(ms);
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  if (d > 0) return t("when.spanDaysHoursMinsSecs", { d, h, m, s });
  // The same "{h}h {m}m {s}s" a ticking clock past an hour reads.
  if (h > 0) return t("battleRun.clockHoursMinsSecs", { h, m, s });
  if (m > 0) return t("battleRun.spanMinsSecs", { m, s });
  return t("battleRun.spanSecs", { n: s });
}

/** A moment in full, in the app's language and the user's zone, with the zone named:
 *  "21 Nov 2026, 12:26:05 CET" — `whenStamp` to the second. `zone` "UTC"
 *  spells it in UTC instead. */
function whenFull(ms: number, zone?: "UTC"): string {
  return new Date(ms).toLocaleString(timeLocale(), {
    ...STAMP_PARTS,
    second: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  });
}

/** THE HOVER OF EVERY SHOWN TIME: the moment in full
 *  in the user's zone, the same in UTC where that differs, and how long ago
 *  it was — ticking, since it is drawn only while the plate is open. The
 *  body of an `Explainer`, or a line under another plate's title where the
 *  time sits inside something that already has a hover (one plate, never
 *  two). */
export function WhenTip({ ms }: { ms: number }) {
  const t = useT();
  const nowMs = useTickingNowMs(true);
  if (!ms) return <>{t("when.neverMid")}</>;
  const utc = new Date(ms).getTimezoneOffset() !== 0;
  return (
    <Stack component="span">
      <span>{whenFull(ms)}</span>
      {utc && <span>{whenFull(ms, "UTC")}</span>}
      <span>
        {ms <= nowMs
          ? t("when.agoLine", { span: ageLabel(t, nowMs - ms) })
          : t("when.inLine", { span: ageLabel(t, ms - nowMs) })}
      </span>
    </Stack>
  );
}

/** A TIME ON SCREEN with its hover (`WhenTip`): `whenLabel`'s short form —
 *  the clock today, "yesterday", else the date — in tabular digits. The
 *  one way to show a moment; a list row that already has a plate puts
 *  `WhenTip` in it instead. */
export function WhenText({
  ms,
  nowMs,
  clock,
  variant = "hint",
  sx,
}: {
  ms: number;
  nowMs: number;
  /** The day is named elsewhere (a list of one day under its heading):
   *  the clock alone, never "yesterday" or a date. */
  clock?: boolean;
  variant?: TypographyProps["variant"];
  sx?: TypographyProps["sx"];
}) {
  const t = useT();
  return (
    <Explainer tip={<WhenTip ms={ms} />}>
      <Typography
        variant={variant}
        sx={[{ ...TABULAR, whiteSpace: "nowrap" }, ...(Array.isArray(sx) ? sx : [sx])]}
      >
        {clock ? whenClock(ms) : whenLabel(t, ms, nowMs).short}
      </Typography>
    </Explainer>
  );
}

/** Just the clock — "11:40". The half of `whenLabel` a list that already
 *  groups its rows under a DAY heading wants, since the day is then said once
 *  above the group rather than on every row (the fight-seed menu). `zone`
 *  "UTC" reads it on the UTC clock instead. */
export function whenClock(ms: number, zone?: "UTC"): string {
  return clockText(ms, { timeZone: zone });
}

/** The HOUR alone, zero-padded, in the user's clock — `02 AM`, or `02` on a
 *  24-hour clock (a locale's "Uhr" left off): a column of hours drawn in
 *  mono digits stands at one width. */
export function whenHour(ms: number, zone?: "UTC"): string {
  return new Intl.DateTimeFormat(timeLocale(), { hour: "2-digit", timeZone: zone })
    .formatToParts(ms)
    .filter((p) => p.type !== "literal" || !p.value.trim())
    .map((p) => p.value)
    .join("")
    .trim();
}

/** `whenClock` to the second where the moment has one: a start the user set. */
export function whenClockExact(ms: number): string {
  return clockText(ms, ms % MINUTE_MS >= 1000 ? { second: "2-digit" } : {});
}

/** The one spelling of a time of day, with what a caller adds to it. */
function clockText(ms: number, more: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleTimeString(timeLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    ...more,
  });
}

/** A SPAN as words, read once: `55s`, `4m 9s`, `2h 5m`. The app's one way
 *  to say how long something took or takes — a time of DAY is `whenLabel`'s,
 *  in the user's regional format, and never looks like this. A span that
 *  ticks on screen is `clockLabel`. */
export function spanLabel(t: TranslateFn, ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t("battleRun.spanSecs", { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t("battleRun.spanMinsSecs", { m, s: s % 60 });
  return t("battleRun.spanHoursMins", { h: Math.floor(m / 60), m: m % 60 });
}

/** `spanLabel` to the minute, never under one: for a span still to come
 *  that a seconds count would only make jitter (a run's time left). */
export function spanMinutesLabel(t: TranslateFn, ms: number): string {
  const m = Math.max(1, Math.round(ms / MINUTE_MS));
  return m < 60
    ? t("battleRun.spanMins", { m })
    : t("battleRun.spanHoursMins", { h: Math.floor(m / 60), m: m % 60 });
}

/** A span on a clock that TICKS: `03m 24s`, the
 *  minutes and seconds always two digits, so the label keeps one width and
 *  moves nothing beside it — it widens only when an hour is added
 *  (`1h 02m 05s`). Units stay, so it never reads as a time of day. */
export function clockLabel(t: TranslateFn, ms: number): string {
  const { hours: h, m: mins, s: secs } = clockParts(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  const m = two(mins);
  const s = two(secs);
  return h > 0
    ? t("battleRun.clockHoursMinsSecs", { h, m, s })
    : t("battleRun.spanMinsSecs", { m, s });
}

/** A running battle's clock against its limit, as one reading: `03m 24s of
 *  08m 00s`. The short form `03:24 / 08:00`,
 *  meant for mono digits — it keeps a header's line for its words. */
export function clockOfLabel(t: TranslateFn, ms: number, limitMs: number | null): string {
  const digits = (at: number) => {
    const { hours: h, m, s } = clockParts(at);
    const two = (n: number) => String(n).padStart(2, "0");
    return h > 0
      ? t("battleRun.clockDigitsHours", { h, m: two(m), s: two(s) })
      : t("battleRun.clockDigits", { m: two(m), s: two(s) });
  };
  return limitMs != null
    ? t("routine.clockOfShort", { elapsed: digits(ms), limit: digits(limitMs) })
    : digits(ms);
}

/** A span's whole seconds (cut, never rounded up) split as a clock reads
 *  them — every hour, then the minutes and seconds of the last one. The one
 *  split `ageLabel` and `clockLabel` share. */
function clockParts(ms: number): { hours: number; m: number; s: number } {
  const total = Math.max(0, Math.floor(ms / 1000));
  return { hours: Math.floor(total / 3600), m: Math.floor(total / 60) % 60, s: total % 60 };
}

/**
 * The DAY a moment falls on, as a heading: "Today", "Yesterday", or its date.
 *
 * The companion to `whenClock` for a grouped list, and the same calendar
 * comparison `whenLabel` makes — the fight-seed menu had its own copy of both
 * (`fightTime`/`fightDay`), which is a fifth spelling of a date in a file that
 * bans them.
 */
export function whenDay(t: TranslateFn, ms: number, nowMs: number): string {
  const day = calendarDay(ms, nowMs);
  if (day === "today") return t("when.dayToday");
  if (day === "yesterday") return t("when.dayYesterday");
  return whenDate(ms, nowMs);
}

/** A GAME day — midnight to midnight UTC, by its first instant — in
 *  `whenDay`'s words, counted in game days: the local calendar would name
 *  the day before "today" between local and UTC midnight. */
export function whenGameDay(t: TranslateFn, dayMs: number, nowMs: number): string {
  const back = (dayStartMs(nowMs) - dayStartMs(dayMs)) / DAY_MS;
  if (back === 0) return t("when.dayToday");
  if (back === 1) return t("when.dayYesterday");
  return whenDate(dayMs + DAY_MS / 2, nowMs);
}

// ───────────────────────────────────────────────────────────────────────────
// A control that answers on itself
//
// A copy, a save, a reset, a picture: the gesture worked, and the place to
// say so is the control that was pressed — not a line of prose elsewhere on
// the screen. Every one of these had grown its own copy of the same three
// steps: replace what was pressed, wait, put it back.
//
// They disagreed on all three. Two durations (1500 in two files), two
// spellings of the timer — one in an effect with cleanup, one a bare
// `setTimeout` in a promise that fired after unmount — and one that never
// reverted at all. `useDidIt` is the single answer; `DID_IT_MS` (motion.ts)
// is the single duration.

/**
 * A mark a control wears for a moment, then drops.
 *
 * `show(mark)` puts it up; it clears itself after `DID_IT_MS`. The mark is
 * whatever the caller needs — a boolean, `{ ok, why }`, a string naming WHICH
 * of several buttons was pressed — so a site keeps its own vocabulary and
 * only the timing is shared.
 *
 * The caller renders its normal state whenever `mark` is null, which is the
 * point: what comes back is what is TRUE NOW, not what was true at the press.
 * A picture button whose subject changed while the tick was up reverts to the
 * new subject's label, because it reads it live rather than from a snapshot
 * taken on the way in.
 *
 * Deliberately NOT a sticky record: this says "that worked", which stops
 * being news. A flip that means "this is how things stand" — a Save-to-team
 * button that must not be pressed twice — is a different thing and keeps its
 * own state, invalidated by the event that makes it false rather than by a
 * clock.
 */
export function useDidIt<T>(): { mark: T | null; show: (mark: T) => void } {
  const [mark, setMark] = useState<T | null>(null);
  useEffect(() => {
    if (mark == null) return;
    const timer = window.setTimeout(() => setMark(null), DID_IT_MS);
    // Cleared on unmount AND on a re-mark: a second press restarts the wait
    // rather than inheriting the first one's remaining time.
    return () => window.clearTimeout(timer);
  }, [mark]);
  return { mark, show: setMark };
}

/** Which calendar day a moment falls on relative to now.
 *
 *  Compared as CALENDAR days — each date's own local midnight — rather than by
 *  dividing a millisecond span: a DST changeover makes a local day 23 or 25
 *  hours long, and the division then reads yesterday morning as two days old
 *  (splitting one sitting across two headings, which is exactly what a heading
 *  exists to prevent). */
function calendarDay(ms: number, nowMs: number): "today" | "yesterday" | "older" {
  const midnightOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = midnightOf(new Date(nowMs));
  const then = midnightOf(new Date(ms));
  if (then >= today) return "today";
  // Yesterday is the calendar day before today's, whatever its length was.
  return then >= midnightOf(new Date(today - 12 * HOUR_MS)) ? "yesterday" : "older";
}

/** A date, with the year only where it is not this one — a list of this
 *  month's runs does not need "2026" on every row. A span of days inside a
 *  sentence uses it rather than `whenDay`, whose "Today" is a heading. */
export function whenDate(ms: number, nowMs: number): string {
  const when = new Date(ms);
  const sameYear = when.getFullYear() === new Date(nowMs).getFullYear();
  return when.toLocaleDateString(
    timeLocale(),
    sameYear
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "short", year: "numeric" },
  );
}

/** One action on a pick row — the lock, the ✕, the "open". Dimmed at rest and
 *  lit on hover or keyboard focus, with its width reserved either way. */
export type PickAction = {
  icon: ReactNode;
  /** Names the button AND titles its hover plate. */
  label: string;
  /** The hover plate's detail line — why, or why not (a disabled action
   *  explains itself, which is exactly when the explanation is wanted). */
  detail?: string;
  disabled?: boolean;
  /** The action asks before it removes something: its button is red. */
  destructive?: boolean;
  /** The event is handed over for the one action that needs an ANCHOR — a
   *  chevron opening a submenu off its own button (the seed menu's builds).
   *  Every other action ignores it, which is why it is optional. */
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
};

/** A row in a pick list. Every field is optional but the title: a config row
 *  carries no faces, a starred enemy carries no time, and the tracks they do
 *  not use stay RESERVED so the columns line up down the list. */
export type PickMenuRowProps = {
  /** Champion portraits (or any leading art). Reserved at `FACE_SLOT` width
   *  whether it holds one face or six; pass nothing and the strip is empty. */
  faces?: ReactNode;
  /** The leading mark is ONE small thing (a `ColorDot`, a glyph) rather than
   *  a strip of portraits, so its cell sizes to content instead of reserving
   *  room for six faces. */
  mark?: boolean;
  /** With `mark`: the cell is only as wide as the glyph, level with the name
   *  line, `CONTROLS.gap.toolbar` from it (a glyph that labels the row's kind
   *  and must not read detached from the name). */
  compactIcon?: boolean;
  /** The NAME, in words. Never an id: an id is evidence and rides `tip`. */
  title: ReactNode;
  /** The words the list's own filter matches, where `title` is markup and
   *  not plain text (a team's colour dot and name). */
  filterText?: string;
  /** At most two badges beside the name — a third belongs in the hover.
   *  They are laid out AFTER the title and never shrink, so a long name
   *  ellipses into them rather than pushing them off the row. */
  titleBadges?: ReactNode;
  /** ONE plain line under the name, at most two facts. */
  detail?: ReactNode;
  /** Won / Lost / Boss / partial — badges, in their own reserved track. */
  status?: ReactNode;
  /** Right-aligned: `whenLabel().short` over a count. */
  when?: string;
  /** The exact stamp, for the hover. */
  whenTip?: ReactNode;
  count?: ReactNode;
  actions?: PickAction[];
  /** Narrower trailing tracks for a list that knows what its rows carry —
   *  a battle row holds one mark and one button (`CONTROLS.battleRow`).
   *  Every row of one list passes the same, or the columns break. */
  tracks?: { status: number; when: number | string; actions: number };
  /** The row is a THING with a menu (`RowMenu`): its right-click opens it,
   *  and a ⋯ at the end of its actions opens the same menu. */
  menu?: { title: string; open: (at: MenuAt) => void };
  /** A SUBMENU MARKER at the row's trailing edge — the row opens another list.
   *
   *  Deliberately not a `PickAction`: that track is a fixed 56px reserved
   *  only on rows that HAVE one, so a list where some rows open a submenu and
   *  some do not had its columns land at two different x.
   *  This is a tight glyph, the width of the chevron and nothing
   *  more, the way a menu marks a submenu anywhere else. */
  submenu?: {
    label: string;
    detail?: string;
    /** Opens the list, ANCHORED to the element handed over — the chevron
     *  itself, so the list hangs off the marker however it was opened.
     *
     *  Fired by a CLICK and by a HOVER over the row: a submenu opens on hover
     *  everywhere else, and asking for a separate click to reach one is not
     *  how a menu behaves. */
    onOpen: (anchor: HTMLElement) => void;
  };
  /** The list has submenu rows, so THIS row reserves the column even when it
   *  has no chevron of its own — every row's tracks then end at one x. */
  submenuSlot?: boolean;
  /** Hovering a row that opens NOTHING shuts whatever a sibling opened — a
   *  submenu that lingered over an unrelated row would be claiming to belong
   *  to it. Only meaningful on a list whose rows carry `submenuSlot`. */
  onHoverNoSubmenu?: () => void;
  /** The whole row's hover plate: the title line, then the detail. */
  tip?: string;
  tipDetail?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** A DOUBLE CLICK on the row. Where a list SELECTS on a click and commits
   *  from a footer press, this is the fast path that does both — nothing on
   *  screen says so, and nothing needs to. */
  onDoubleClick?: () => void;
  /** Rendered OUTSIDE a menu — in a dialog's own list (the fight archive).
   *  A `MenuItem` needs a `MenuList` above it (MUI throws without one), so
   *  the row becomes a `ButtonBase` with the identical tracks: the anatomy is
   *  the point, not which element carries it. */
  standalone?: boolean;
  /** A standalone row with two face strips stacks, as in a
   *  narrow window, when its list says it is too narrow for them. */
  stack?: boolean;
};

/**
 * The one row every pick list is built from.
 *
 * Tracks, left to right: faces | name + badges over one detail line | status
 * badges | when over count | actions. `CONTROLS.pickRow` owns the widths.
 *
 * Two rules the layout enforces rather than trusts:
 *
 *  - **Badges never clip.** The name and its badges share one flex row where
 *    the NAME is the only shrinking part (`minWidth: 0` on it, `flex: 0 0
 *    auto` on them), so a long champion name ellipses at the badge's edge and
 *    the badge stays whole. The other way round — a
 *    badge squeezed to nothing by a long name — is what the old rows did.
 *  - **Nothing shifts between rows.** The status and action tracks keep their
 *    width when empty, so the detail line of a row with no badges begins at
 *    the same x as one with two.
 *
 * The hover goes on the TEXT rather than around the MenuItem: MUI's MenuList
 * scans only its immediate children for focusable items, so wrapping the row
 * itself would quietly make the whole menu mouse-only (the fight-seed menu
 * learned this the hard way).
 */
export function PickMenuRow(props: PickMenuRowProps) {
  // Under the list's own filter it matches on its name and detail line.
  const shows = usePickFilter(
    `${props.filterText ?? shownText(props.title)} ${shownText(props.detail)}`,
    props.disabled ? undefined : props.onClick,
  );
  return shows ? <PickMenuRowShown {...props} /> : null;
}

function PickMenuRowShown(props: PickMenuRowProps) {
  // A list OPENS on its current pick: the row chosen
  // as it mounts scrolls itself into view, once — a pick made later is
  // already where the user is looking.
  const scrollOnOpen = useCallback(
    (el: HTMLElement | null) => {
      if (el && props.selected) el.scrollIntoView({ block: "nearest" });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
    [],
  );
  const t = useT();
  const menu = props.menu;
  const actions: PickAction[] | undefined = menu
    ? [
        ...(props.actions ?? []),
        {
          icon: <MoreHorizRounded sx={{ fontSize: CONTROLS.actionGlyph }} />,
          label: t("common.more"),
          detail: t("common.moreDetail"),
          onClick: (e) => menu.open(menuUnder(e.currentTarget)),
        },
      ]
    : props.actions;
  const menuProps = menu ? rowMenuProps(menu.title, menu.open) : {};
  // A row with a `tip` keeps that ONE plate: while
  // its title or detail is cut, the plate leads with the cut line in full and
  // the tip follows under it. A row without one unrolls each line on its own.
  const titleCut = useCutText();
  const detailCut = useCutText();
  const unrolled = [
    titleCut.cut ? shownText(props.title) : "",
    detailCut.cut && typeof props.detail === "string" ? props.detail : "",
  ].filter((line) => line !== "");
  // A row whose detail is the OPPONENTS' faces (anything not text): the
  // name track never gets narrower than their strip, so the faces slot gives
  // up its empty left part instead of their faces being cut; and our faces
  // stand at the row's foot, level with theirs under the title, rather than
  // centred beside two lines.
  const facesDetail = props.detail != null && typeof props.detail !== "string";
  // A narrow window has no width for two
  // face strips side by side — a standalone row puts ours on a line of its
  // own, above the name and theirs.
  const narrowWindow = useWindowShape().narrow;
  const stacked =
    (narrowWindow || props.stack === true) && facesDetail && props.standalone === true;
  const nameTrack = facesDetail ? { ...NAME_TRACK, minWidth: CONTROLS.enemyFaceStrip } : NAME_TRACK;
  const faceSlot = stacked
    ? {
        ...FACE_SLOT,
        width: "100%",
        flex: "1 0 100%",
        mr: 0,
        pt: CONTROLS.pickRow.padY,
        justifyContent: "flex-start",
      }
    : facesDetail
      ? {
          ...FACE_SLOT,
          alignSelf: "stretch",
          alignItems: "flex-end",
          pb: CONTROLS.pickRow.padY,
          // Our team starts at the row's start — every battle
          // row holds one team size, so no six-face track to line up.
          ...(props.standalone && { width: "auto", justifyContent: "flex-start" }),
        }
      : FACE_SLOT;
  const text = (
    // CLIPS at its own edge. Narrower than its badges (a row in a narrow
    // window, the name already ellipsed to nothing), the badges used to run
    // on over the status mark and the time.
    <Box sx={{ ...nameTrack, overflow: "hidden", py: CONTROLS.pickRow.padY }}>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", minWidth: 0 }}>
        {/* The ONLY shrinking part of the title line — badges keep their
            width and the name ellipses into them. */}
        {/* A row with a `tip` already carries a plate on its whole text, so
            the name unrolls only where there is none. */}
        <MeasuredHover label={props.tip ? "" : shownText(props.title)}>
          {(ref) => (
            <Typography
              ref={props.tip ? titleCut.measure : ref}
              variant="body"
              noWrap
              sx={TRUNCATES}
            >
              {props.title}
            </Typography>
          )}
        </MeasuredHover>
        {props.titleBadges != null && (
          <Stack
            direction="row"
            spacing={CONTROLS.gap.wrap}
            sx={{ alignItems: "center", flex: "0 0 auto" }}
          >
            {props.titleBadges}
          </Stack>
        )}
      </Stack>
      {/* The detail ellipses at the SAME width as the title above it (a fight's
          enemy list ran out over the row's own
          when-column and past the paper, while the place above it stopped
          at the column's edge).

          `display: block` is the whole fix, and it is not decoration: the
          `hint` role renders INLINE, and an inline box ignores both `width`
          and `overflow: hidden`, so `noWrap`'s `text-overflow` had nothing
          to clip against and the line simply grew to its content (measured
          381px inside a 190px cell). The title escaped it by sitting in a
          flex row, which gives its child a definite width.

          An EMPTY detail is no detail: `teamHistorySummary` returns "" for a
          team its portraits already show whole, and a `!= null` test let that
          render an empty line — so team rows stood a line taller than the
          champion rows beside them, which is the misalignment this shared row
          exists to prevent. Tested on the value, not on its presence. */}
      {props.detail != null &&
        props.detail !== "" &&
        // TEXT gets the ellipsing hint line; anything else (a fight row's
        // opponent portraits) is drawn as-is. A strip
        // of faces inside a `noWrap` Typography is laid out as one
        // unbreakable text run and clipped mid-portrait, which is the
        // opposite of what a fixed-width row wants from it.
        (typeof props.detail === "string" ? (
          <MeasuredHover label={props.tip ? "" : props.detail}>
            {(ref) => (
              <Typography
                ref={props.tip ? detailCut.measure : ref}
                variant="hint"
                noWrap
                sx={{ ...TRUNCATES, display: "block", width: "100%", color: "text.secondary" }}
              >
                {hoverMarks(props.detail)}
              </Typography>
            )}
          </MeasuredHover>
        ) : (
          // A FACES detail reserves its track, exactly as the ally strip
          // above it does (`FACE_SLOT`): drawn to its content, a row with one
          // opponent and a row with four left their icons starting at one x
          // and ending at four different ones, which reads as ragged down a
          // list. The width is the strip's own
          // (`enemyFaceStrip`), so a short row leaves the tail empty rather
          // than letting the next column drift left.
          // Its width is the name track's, never less than the strip's own
          // (`enemyFaceStrip`, the track's floor): a fixed strip of five
          // starts at one x on every row, and a `FitFaceStrip` fills the room
          // up to the status track with more faces before its "+N".
          <Box
            sx={{
              minWidth: 0,
              display: "flex",
              alignItems: "center",
              width: "100%",
            }}
          >
            {props.detail}
          </Box>
        ))}
    </Box>
  );
  // The tracks are the anatomy; which element carries them is not. Inside a
  // menu that must be a `MenuItem` (MUI's MenuList only scans for those, and
  // a MenuItem outside a MenuList throws); in a dialog's own list it is a
  // ButtonBase wearing the same geometry.
  // The actions light up for the pointer AND for the keyboard: a row reached
  // with the arrow keys must show what it offers. Stated on whatever element
  // ENCLOSES both halves, so the two compositions at the end light alike.
  const litOnHover = {
    [`&:hover .${PICK_ACTIONS_CLASS}, &:focus-within .${PICK_ACTIONS_CLASS}`]: { opacity: 1 },
  } as const;
  const rowSx = {
    ...litOnHover,
    gap: CONTROLS.gap.toolbar,
    width: "100%",
    minWidth: 0,
    minHeight: CONTROLS.pickRow.minH,
  } as const;
  const standaloneSx = {
    ...rowSx,
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    textAlign: "left",
    px: CONTROLS.pad.box,
    // The pickable half takes the row's free width; its actions sit beside it
    // as a sibling (see below), so the hover plate belongs to the wrapper.
    flex: 1,
    // Stacked, ONE grid for every row: our faces over the name and theirs
    // on the left, the result over the time on the right — never parts
    // scattered by a wrap.
    ...(stacked && {
      display: "grid",
      gridTemplateColumns: "minmax(0, 1fr) auto",
      rowGap: 0,
      "& > :nth-child(1)": { gridColumn: 1, gridRow: 1 },
      "& > :nth-child(2)": { gridColumn: 1, gridRow: 2 },
      "& > :nth-child(3)": { gridColumn: 2, gridRow: 1 },
      "& > :nth-child(4)": { gridColumn: 2, gridRow: 2 },
      // The result and the time as wide as they read, not their tracks.
      "& > :nth-child(3), & > :nth-child(4)": { width: "auto" },
      // Too narrow for a strip beside them: each strip its own line, the
      // result and the time a third — never over the faces.
      containerType: "inline-size",
      [`@container (max-width: ${CONTROLS.layout.stackRowsW}px)`]: {
        "& > :nth-child(1), & > :nth-child(2)": { gridColumn: "1 / -1" },
        "& > :nth-child(3)": { gridColumn: 1, gridRow: 3, justifySelf: "end" },
        "& > :nth-child(4)": { gridColumn: 2, gridRow: 3 },
      },
    }),
  } as const;
  const body = (
    <>
      {props.faces != null && (
        <ListItemIcon
          sx={props.mark ? (props.compactIcon ? COMPACT_MARK_SLOT : MARK_SLOT) : faceSlot}
        >
          {props.faces}
        </ListItemIcon>
      )}
      {props.tip ? (
        // TWO boxes, and both are load-bearing. The outer one takes the row's
        // free width (`flex: 1`); the inner `width: 100%` is what carries it
        // through IconLabel's anchor span, which is `inline-flex` with
        // `flex: 0 0 auto` and would otherwise collapse the text to nothing
        // — a name that renders but measures 0 wide, which reads to a test
        // (and to a click) as hidden.
        <Box sx={{ ...nameTrack, display: "flex" }}>
          <IconLabel
            label={unrolled.length > 0 ? unrolled[0] : props.tip}
            detail={
              unrolled.length > 0 ? (
                <Stack component="span">
                  {unrolled.slice(1).map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                  <span>{props.tip}</span>
                  {props.tipDetail != null && <span>{props.tipDetail}</span>}
                </Stack>
              ) : (
                props.tipDetail
              )
            }
            fullWidth
          >
            <Box sx={{ width: "100%", minWidth: 0 }}>{text}</Box>
          </IconLabel>
        </Box>
      ) : (
        text
      )}
      {/* Reserved whether or not this row has badges — an empty track is what
          keeps the column edges straight down a mixed list. */}
      <Stack
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{
          // FIXED, and sized for what a row may carry: one word badge and one
          // `StatusMark`. It used to be a floor that a second word badge grew
          // past — into the name, which was the only part allowed to shrink.
          // The states that are not words (boss,
          // partial, theorycraft) are marks now, so two always fit; a badge
          // squeezed to nothing is still the failure this row exists to
          // prevent, and the fixed width is what
          // makes it impossible rather than merely unlikely.
          width: (props.tracks ?? CONTROLS.pickRow).status,
          flex: "0 0 auto",
          alignItems: "center",
          justifyContent: "flex-end",
        }}
      >
        {props.status}
      </Stack>
      {(props.when != null || props.count != null) && (
        <Box
          sx={{
            width: (props.tracks ?? CONTROLS.pickRow).when,
            flex: "0 0 auto",
            textAlign: "right",
            ...TABULAR,
          }}
        >
          {props.when != null &&
            (props.whenTip ? (
              // The cell shows the SHORT stamp ("yesterday"); the hover is the
              // same instant written out. Not an explanation — the same fact
              // the fixed track had no room for, so it is always armed rather
              // than measured, and it states a cut stamp in full: the one plate.
              <IconLabel label={props.whenTip} bare>
                <Typography variant="hint" noWrap sx={{ display: "block", color: "text.primary" }}>
                  {props.when}
                </Typography>
              </IconLabel>
            ) : (
              <TruncatedText variant="hint" sx={{ color: "text.primary" }} text={props.when} />
            ))}
          {props.count != null && (
            <MeasuredHover label={shownText(props.count)}>
              {(ref) => (
                <Typography
                  ref={ref}
                  variant="hint"
                  noWrap
                  sx={{ display: "block", color: "text.secondary" }}
                >
                  {props.count}
                </Typography>
              )}
            </MeasuredHover>
          )}
        </Box>
      )}
    </>
  );
  // The actions are a SIBLING of the pickable tracks, never a child of them.
  // Two reasons, and both were bugs:
  //  - a disabled `MenuItem` sets `pointer-events: none` on its whole subtree,
  //    so a row dimmed while a search runs took its own buttons down with it —
  //    and locking a run mid-search is exactly the thought this list is for.
  //    `pointerEvents: "auto"` takes them back.
  //  - `standalone` renders the row as a `ButtonBase`, and a `<button>` inside
  //    a `<button>` is invalid: the browser's handling of the inner click is
  //    undefined and React warns on the nesting.
  /** The marker's own element, so a hover over the ROW can anchor the list to
   *  the chevron rather than to wherever the pointer happens to be. */
  const submenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const openSubmenu = () => {
    const el = submenuAnchorRef.current;
    if (el != null) props.submenu?.onOpen(el);
  };
  const submenuMark = (props.submenu != null || props.submenuSlot === true) && (
    // The row's LAST track, always the same width, so the chevrons line up
    // down the list and a row without one still ends where the others do. It
    // stays lit at rest — it is the only way into what it opens, and a faded
    // chevron reads as a disabled button.
    <Box
      ref={submenuAnchorRef}
      sx={{
        width: CONTROLS.pickRow.submenu,
        flex: "0 0 auto",
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        // Pulled back over the row's gap: the marker belongs to the edge, not
        // to a column with air in front of it.
        ml: -CONTROLS.gap.toolbar,
      }}
    >
      {props.submenu != null && (
        // A MARK, not a button: the row opens the list on hover and the
        // chevron only says that it does. Its own hover plate and lift were
        // a second explanation of a gesture the row already performs
        // — and a plate over the row is exactly where the
        // list it opens wants to be.
        <SubmenuMark />
      )}
    </Box>
  );
  const actionsCluster = actions != null && actions.length > 0 && (
    // Out of a picture of the row (`nodeShotBytes`): its buttons are chrome.
    <Stack
      direction="row"
      className={PICK_ACTIONS_CLASS}
      data-shot-skip=""
      sx={{
        width: (props.tracks ?? CONTROLS.pickRow).actions,
        flex: "0 0 auto",
        justifyContent: "flex-end",
        opacity: CONTROLS.pickRow.restOpacity,
        pointerEvents: "auto",
        transition: "opacity 120ms ease-out",
        [REDUCED_MOTION]: { transition: "none" },
      }}
    >
      {actions.map((a, i) => (
        <MaybeIconLabel key={i} label={a.label} detail={a.detail}>
          <IconButton
            aria-label={plainName(a.label)}
            color={a.destructive ? "error" : undefined}
            disabled={a.disabled}
            onClick={(e) => {
              // The row itself picks; its buttons do their own thing.
              e.stopPropagation();
              a.onClick(e);
            }}
          >
            {a.icon}
          </IconButton>
        </MaybeIconLabel>
      ))}
    </Stack>
  );
  return props.standalone ? (
    <Box
      {...menuProps}
      ref={scrollOnOpen}
      // The pick wears the cursor ring of a pane that walks its list by key
      // (`PANE_SX_CURSOR`).
      data-cursor={props.selected ? "true" : undefined}
      onMouseEnter={props.submenu != null ? openSubmenu : props.onHoverNoSubmenu}
      sx={{
        ...litOnHover,
        display: "flex",
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        minWidth: 0,
        pr: actionsCluster ? CONTROLS.pad.box : 0,
        // `selected` means the same thing on both compositions or it means
        // nothing: a `MenuItem` paints it from the theme, and a `ButtonBase`
        // silently ignored it, so the one row that is CHOSEN looked identical
        // to the rest wherever a list rendered standalone.
        ...(props.selected ? { bgcolor: "action.selected" } : null),
        // Lit only where a click DOES something: a
        // row that only has a menu (right-click, its ⋯) does not promise one.
        ...(props.onClick || props.onDoubleClick
          ? { "&:hover": { bgcolor: "action.hover" } }
          : null),
      }}
    >
      <ButtonBase
        disabled={props.disabled}
        onClick={props.onClick}
        onDoubleClick={props.onDoubleClick}
        aria-current={props.selected ? "true" : undefined}
        sx={standaloneSx}
      >
        {body}
      </ButtonBase>
      {actionsCluster}
      {submenuMark}
    </Box>
  ) : (
    <MenuItem
      {...menuProps}
      ref={scrollOnOpen}
      selected={props.selected}
      disabled={props.disabled}
      onClick={props.onClick}
      onDoubleClick={props.onDoubleClick}
      // A submenu opens on HOVER, the way one does anywhere else — reaching
      // the builds should not cost a separate click.
      // The chevron stays clickable for the keyboard and for a pointer that
      // goes straight to it.
      onMouseEnter={props.submenu != null ? openSubmenu : props.onHoverNoSubmenu}
      sx={rowSx}
    >
      {body}
      {actionsCluster}
      {submenuMark}
    </MenuItem>
  );
}

/** Marks a row's action cluster so the row's own hover/focus can light it.
 *  A class rather than React state: a list of a thousand rows must not
 *  re-render because the pointer crossed one. */
const PICK_ACTIONS_CLASS = "rm-pick-actions";

/** A heading inside a pick list ("Today", a team's group). Rendered as a
 *  `ListSubheader`, which the theme already dresses in the gold small-caps
 *  every section title wears. */
export function PickMenuHeading({ children }: { children: ReactNode }) {
  // While the list's own filter narrows it, the rows that match stand
  // without their groups' headings: a heading over nothing is noise.
  const filter = use(PickFilterContext);
  if (filter != null && filter.needle !== "") return null;
  return <ListSubheader disableSticky>{children}</ListSubheader>;
}

/**
 * The container behind every pick list: the anchored menu, the filter box
 * that appears once the list is long, the empty state, and a footer action.
 *
 * What it owns, so no surface has to remember it again:
 *
 *  - the filter appears at `FILTER_FROM` rows and not before;
 *  - typing in it does not reach MUI's typeahead (which would jump focus to
 *    a row on every keystroke) while Escape still closes the menu;
 *  - Enter picks the only remaining hit — filtering to one row and pressing
 *    Enter is what people do;
 *  - an empty list says so as a title + detail pair, and a filter that
 *    matches nothing says something different from a list that IS empty.
 *
 * Rows come as children so a surface can put headings between them; `filter`
 * is what the surface already narrowed by, since only it knows what its rows
 * are made of.
 */

/** Rows above and below the window, so a normal scroll never outruns it. */
const PICK_OVERSCAN = 8;

/** sx fragment: a WINDOWED list is never the browser's scroll anchor. Its
 *  spacers are estimates, so swapping rows changes the height above the
 *  view; the browser then nudged the scroll offset to keep the view still,
 *  the window read the nudge as a scroll and swapped again — a fast wheel
 *  spin ran that loop until React gave up ("Maximum update depth exceeded"). */
const NO_SCROLL_ANCHOR = { overflowAnchor: "none" } as const;

/** Rows drawn to MEASURE a windowed list's pitch, before the window is known. */
const PICK_MEASURE = 24;

/** Marks the two spacers, so the measuring can tell a whole list from a
 *  windowed one, and the sticky filter box, whose height is not a row's. */
const WINDOW_SPACER = "data-window-spacer";
const PICK_FILTER_BOX = "data-pick-filter";

/** Below this many rows a list is drawn whole: windowing costs a scroll
 *  subscription and a measurement, and a short list gains nothing for it. */
const VIRTUALIZE_FROM = 80;

/**
 * DRAW ONLY THE ROWS ON SCREEN, with a spacer standing in for the rest.
 *
 * A pick row draws two portrait strips, so the cost of a long list is per ROW
 * and the browser cannot skip what is in the DOM: a thousand of them made
 * scrolling barely move.
 *
 * THE PITCH IS MEASURED, never declared — a pick row's height comes out of
 * the avatar sizes and the theme's padding, so a hardcoded number would
 * desync the spacers the first time either changed.
 *
 * It is measured from the LIST rather than from one row, which is what makes
 * a list with day HEADINGS between its groups work: the average height per
 * child is exact enough to place a spacer, because the spacer only has to
 * reserve the right TOTAL — the rows inside the window lay themselves out.
 * Measured while the list is whole (the first render), so the measurement
 * never feeds on a list this hook has already windowed.
 */
function useRowWindow(on: boolean, children: ReactNode) {
  // The rows ARE the children here: windowing means slicing them, and there
  // is no other handle on "this list's top-level rows".
  // Only for a list that ASKED: every pick list in the app runs this hook,
  // and cloning the rows of the ones that never window is pure cost.
  // KEPT across the window's own renders: a scroll
  // re-renders this list, and fresh clones of every row are new elements, so
  // every row on screen re-rendered on every scroll tick. The same element
  // objects let React skip the rows that stay in the window.
  const all = useMemo(
    // eslint-disable-next-line @eslint-react/no-children-to-array
    () => (on ? Children.toArray(children) : []),
    [on, children],
  );
  /** The list element, taken by a CALLBACK ref: the measuring and the scroll
   *  subscription both need it the moment it lands, and neither may read a
   *  ref during render. */
  const [host, setHost] = useState<HTMLUListElement | null>(null);
  /** A STABLE ref that never lets go of a live node — `MeasuredHover`'s rule,
   *  for its reason. `MenuList` forks its own roving-focus ref into this one,
   *  and that fork's identity changes as rows register, so React detaches
   *  (`null`) and re-attaches the SAME node each time. A bare `setHost` took
   *  both legs: null, node, re-render the rows, they re-register, the fork
   *  changes again — "Maximum update depth exceeded", on every pick list in
   *  the app whether it windowed or not (the locked-team seed).
   *  The node only goes away with this component, so the null leg says
   *  nothing worth a render. */
  const attach = useCallback((node: HTMLUListElement | null) => {
    if (node != null) setHost(node);
  }, []);

  /** The nearest ANCESTOR that scrolls. This list does not scroll itself —
   *  the dialog's tab box or the menu's paper does — so the offsets come from
   *  there. Found by its STYLE, never by whether it overflows right now: the
   *  list lands empty and the fights arrive a moment later, so at this point
   *  nothing overflows yet and a walk for "taller than its box" ran past the
   *  real scroller to whatever happened to overflow further up. */
  const scroller = useMemo(() => (host ? scrollParent(host) : null), [host]);

  /** THE LIST'S GEOMETRY IS AN EXTERNAL STORE — the browser owns the scroll
   *  offset and the laid-out heights, and this hook only reads them.
   *
   *  ONE snapshot string, because `useSyncExternalStore` compares snapshots
   *  by identity: a fresh object per frame would re-render on every frame.
   *
   *  The PITCH is the MEDIAN height of the rows drawn right now, read on
   *  every scroll and every resize of the list. A median, so a day HEADING
   *  among the rows does not drag it: a spacer only has to reserve about the
   *  right total, and the rows inside the window lay themselves out. Read
   *  off the DRAWN rows, never off the spacers, so the window never measures
   *  its own output — which rows are drawn does not change how tall a row
   *  is. It used to be taken once off the WHOLE list and dropped whenever
   *  the row count changed, so a list that fills a page at a time drew every
   *  row it held on every page; and a pitch read
   *  once, off rows not yet at full height, stayed wrong for good. */
  const pitchRef = useRef(0);
  const read = useCallback(() => {
    // Only while the list's own rows are drawn: a list still loading or
    // empty holds a spinner or an empty-state row, which is not a row.
    if (host != null && all.length >= VIRTUALIZE_FROM) {
      const heights = [...host.children]
        .filter(
          (el): el is HTMLElement =>
            el instanceof HTMLElement &&
            !el.hasAttribute(WINDOW_SPACER) &&
            !el.hasAttribute(PICK_FILTER_BOX),
        )
        .map((el) => el.offsetHeight)
        .sort((x, y) => x - y);
      const median = heights[Math.floor(heights.length / 2)] ?? 0;
      if (median > 0) pitchRef.current = median;
    }
    const pitch = pitchRef.current;
    // THE ROWS TO DRAW, not the pixel offset: a
    // snapshot that moved with every pixel re-rendered on every scroll event,
    // and a window that moves a row at a time swapped rows on most of them.
    // The window moves in steps of `PICK_OVERSCAN` rows — the overscan keeps
    // the edge covered — so a quick wheel spin is a few renders, not one per
    // event. 0:0 = nothing to window against.
    if (!scroller || scroller.clientHeight === 0 || pitch === 0) return `0:0:${pitch}`;
    const [start, end] = windowRange(
      scroller.scrollTop,
      scroller.clientHeight,
      pitch,
      all.length,
      PICK_OVERSCAN,
    );
    const step = PICK_OVERSCAN;
    const from = Math.floor(start / step) * step;
    const to = Math.min(all.length, Math.ceil(end / step) * step);
    return `${from}:${to}:${pitch}`;
  }, [host, scroller, all.length]);
  const snap = useSyncExternalStore(
    useCallback(
      (onChange: () => void) => {
        if (!scroller) return () => {};
        scroller.addEventListener("scroll", onChange, { passive: true });
        // Rows that GROW after they land (portraits, a font) change the
        // pitch with no scroll at all.
        const resized = host ? new ResizeObserver(onChange) : null;
        if (host) resized?.observe(host);
        return () => {
          scroller.removeEventListener("scroll", onChange);
          resized?.disconnect();
        };
      },
      [scroller, host],
    ),
    read,
    () => "0:0:0",
  );
  const [start, end, pitch] = snap.split(":").map(Number) as [number, number, number];

  // Too short to be worth it, or no scroller to window against: whole.
  if (!on || all.length < VIRTUALIZE_FROM || (pitch > 0 && end === 0))
    return [null, on ? attach : undefined] as const;
  // Not measured yet: the first rows only, to measure — the next read takes
  // the pitch off them and the window follows at once.
  if (pitch === 0)
    return [<Fragment key="measure">{all.slice(0, PICK_MEASURE)}</Fragment>, attach] as const;

  const spacer = { "aria-hidden": true, [WINDOW_SPACER]: "" };
  return [
    <Fragment key="window">
      {start > 0 && <li {...spacer} style={{ height: start * pitch }} />}
      {all.slice(start, end)}
      {end < all.length && <li {...spacer} style={{ height: (all.length - end) * pitch }} />}
    </Fragment>,
    attach,
  ] as const;
}

/** A pick list's OWN filter, as the rows see it (`PickMenu` without a
 *  `filter`). Each row matches itself — so a row drawn by a wrapper
 *  (`FightDigestRow`, `TeamPickRows`) filters like any other — and a
 *  matching row registers, which is how the list knows "nothing matches"
 *  and what Enter takes. Null = no own filter here, every row shows. */
type PickFilter = {
  needle: string;
  fold: (s: string) => string;
  register: (pick: (() => void) | undefined) => () => void;
};
const PickFilterContext = createContext<PickFilter | null>(null);

/** Whether a row saying `text` shows under the list's own filter; a
 *  matching one registers `pick` (what Enter takes when it is the one row
 *  left; undefined for a row Enter must not take). A row with no words to
 *  read (`text` empty: its name is markup) always shows — never hidden for
 *  what the filter cannot see. */
function usePickFilter(text: string, pick: (() => void) | undefined): boolean {
  const filter = use(PickFilterContext);
  const blind = text.trim() === "";
  const shows =
    filter == null || filter.needle === "" || blind || filter.fold(text).includes(filter.needle);
  const pickRef = useRef(pick);
  useLayoutEffect(() => {
    pickRef.current = pick;
  });
  // A blind row shows, but Enter never takes what the filter did not match.
  const takes = pick != null && !blind;
  useLayoutEffect(() => {
    if (filter == null || filter.needle === "" || !shows) return;
    return filter.register(takes ? () => pickRef.current?.() : undefined);
  }, [filter, shows, takes]);
  return shows;
}

export function PickMenu(props: {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  /** Menu width. Defaults to the pick-list width. */
  width?: number;
  /** Hang off the anchor's RIGHT edge, growing leftwards — for a control at
   *  the right of a narrow card, so the list stays over the card. */
  alignEnd?: boolean;
  /** How many rows exist BEFORE filtering — decides whether a filter box
   *  appears at all. */
  rowCount: number;
  /** The caller's own filter, for a list that matches on more than its
   *  rows show (a champion inside a team, a stat). Without it the list
   *  filters ITSELF, by each row's name and detail line (a list that
   *  forgot to wire one had none at all). */
  filter?: {
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    /** Fired when Enter is pressed with exactly one row left. */
    onEnter?: () => void;
    /** True when the filter left nothing — picks the "no match" wording. */
    noMatch?: boolean;
    /** A control at the field's trailing edge, on the same line — for a
     *  switch that changes WHICH rows the list offers rather than narrowing
     *  the ones it has ("show the archived ones too"). It sits beside the
     *  box, not above the rows, because it is part of asking the question.
     *  Keep it to one icon button: the field is what this row is for. */
    trailing?: ReactNode;
  };
  /** ALWAYS draw the filter, however few rows there are. For a list that
   *  lives in a FIXED frame (the subject dialog's tabs): the box is the same
   *  size whatever the list holds, so a filter that came and went with the
   *  row count moved the rows under the pointer as one was added. A menu
   *  that hangs off a button keeps the threshold — there a handful of rows
   *  really is not something to filter. */
  alwaysFilter?: boolean;
  /** A menu of verbs and settings (the Play press's caret): its entries are
   *  read, not searched, so it never offers a filter — `rowCount` there
   *  counts headings and setting blocks too. */
  neverFilter?: boolean;
  /** Shown when there are no rows at all. */
  empty?: { title: string; detail?: string };
  /** The rows are still being READ: with none yet, a spinner stands where
   *  `empty` would — never an empty state for rows that have not arrived. */
  loading?: boolean;
  /** Shown instead when a filter matched nothing. */
  noMatch?: { title: string; detail?: string };
  /** VIRTUALIZE the rows: draw only the ones on screen, with spacers above
   *  and below for the rest.
   *
   *  For a list that can run to thousands — the deep fight archive (scrolling a
   *  thousand rows barely moved). A pick row
   *  draws two portrait strips, so the cost is per ROW and not per pixel,
   *  and the browser cannot skip what is in the DOM.
   *
   *  Every row must be the SAME height, which a pick row is (its tracks are
   *  fixed). The pitch is MEASURED (the list's average child) rather than
   *  declared, so a theme change cannot desync the spacers from the rows. Off by
   *  default: a list of five gains nothing and pays a scroll listener. */
  virtualize?: boolean;
  /** Below a divider at the foot — "Clear history…", "Save as a team…". */
  footer?: ReactNode;
  /** Opened by HOVER, so it must not behave like a modal: no backdrop to
   *  swallow the pointer on its way back to the parent list, and no focus
   *  steal from the row the pointer is still on. The parent keeps the
   *  keyboard; this list is reached with the pointer or by clicking the
   *  chevron, which focuses it the ordinary way. */
  hoverOpened?: boolean;
  /** NOT ANCHORED — the same list, laid into a surface that is already open
   *  (the subject dialog's tabs). Everything that makes a pick list a pick
   *  list is in the rows, the filter and the empty states, and none of it is
   *  about hanging off a button: a list that has to live in a dialog would
   *  otherwise be re-implemented beside this one and drift from it.
   *
   *  `anchorEl`, `onClose` and `hoverOpened` are unread in this mode; the
   *  host owns the frame and the way out. */
  inline?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const fold = useFold();
  const [ownText, setOwnText] = useState("");
  // A list opens unfiltered each time.
  const [wasOpen, setWasOpen] = useState(props.open);
  if (wasOpen !== props.open) {
    setWasOpen(props.open);
    if (!props.open) setOwnText("");
  }
  const offersFilter =
    props.neverFilter !== true && (props.alwaysFilter === true || props.rowCount >= FILTER_FROM);
  // Its OWN filter, where the caller wired none: the rows match themselves
  // (`usePickFilter`). Not on a windowed list — a row that hides itself
  // would still hold its slot there.
  const ownsFilter = props.filter == null && offersFilter && props.virtualize !== true;
  const needle = ownsFilter ? fold(ownText.trim()) : "";
  // The rows that match, each with what Enter would do on it.
  const [hits] = useState(() => new Map<object, (() => void) | undefined>());
  const [hitCount, setHitCount] = useState(0);
  const ownFilter = useMemo<PickFilter | null>(
    () =>
      ownsFilter
        ? {
            needle,
            fold,
            register: (pick) => {
              const token = {};
              hits.set(token, pick);
              setHitCount(hits.size);
              return () => {
                hits.delete(token);
                setHitCount(hits.size);
              };
            },
          }
        : null,
    [ownsFilter, needle, fold, hits],
  );
  // Enter takes the one PICK row left: a verb or a disabled row that matches
  // keeps the list from saying "nothing matches", never Enter from a pick.
  const onlyPick = () => {
    const picks = [...hits.values()].filter((p) => p != null);
    return picks.length === 1 ? picks[0] : undefined;
  };
  const filter =
    props.filter ??
    (ownsFilter
      ? {
          value: ownText,
          onChange: setOwnText,
          placeholder: t("common.filter"),
          noMatch: needle !== "" && hitCount === 0,
          onEnter: () => onlyPick()?.(),
        }
      : null);
  const noMatch = props.noMatch ?? { title: t("common.noMatch") };
  const showLoading = props.rowCount === 0 && props.loading === true;
  const showEmpty = !showLoading && props.rowCount === 0 && props.empty != null;
  const showNoMatch = !showEmpty && filter != null && filter.noMatch === true;
  const rows = props.children;
  const [windowedRows, attachList] = useRowWindow(props.virtualize === true, rows);
  const body = (
    <>
      {filter != null && offersFilter && (
        // STICKY, in every pick list (`PopoutSearch`). The box is how
        // you get to a row a thousand down, so scrolling to that row must
        // not take it off screen — and a list long enough to need a filter
        // is exactly a list long enough to scroll. It sits ON the paper, so
        // the rows pass under it rather than through it.
        <PopoutSearch
          autoFocus
          placeholder={filter.placeholder}
          value={filter.value}
          onChange={filter.onChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && filter.onEnter) {
              e.preventDefault();
              filter.onEnter();
              return;
            }
            if (e.key !== "Escape") e.stopPropagation();
          }}
          trailing={filter.trailing}
        />
      )}
      {showLoading && (
        <Box component="li" sx={{ py: CONTROLS.pad.box }}>
          <PageLoading />
        </Box>
      )}
      {showEmpty && <MenuEmptyRow label={props.empty!.title} detail={props.empty!.detail} />}
      {showNoMatch && <MenuEmptyRow label={noMatch.title} detail={noMatch.detail} />}
      {/* Under its own filter the rows stay MOUNTED, each hiding itself:
          a row that unmounted could not say it matches again. */}
      {/* Always a provider, null without an own filter: a list never reads
          the filter of a list it happens to be rendered inside. */}
      {!showLoading && !showEmpty && (
        <PickFilterContext value={ownFilter}>
          {(ownsFilter || !showNoMatch) && (windowedRows ?? rows)}
        </PickFilterContext>
      )}
      {props.footer != null && (
        // Pinned to the bottom the way the filter is to the top: a footer
        // that scrolls away with a long list is a footer nobody finds.
        <Box sx={{ position: "sticky", bottom: 0, zIndex: 1, bgcolor: "background.paper" }}>
          <Divider />
          {props.footer}
        </Box>
      )}
    </>
  );
  // LAID IN rather than hung off an anchor. `MenuList` and not a bare Box:
  // the rows are menu items, and the list is what gives them their roles and
  // their arrow-key movement — the half of a menu that is about the LIST
  // rather than about the popover.
  if (props.inline)
    return (
      <MenuList
        ref={attachList}
        sx={{ width: CONTROLS.fill, py: 0, ...(props.virtualize ? NO_SCROLL_ANCHOR : null) }}
        disablePadding
      >
        {body}
      </MenuList>
    );
  return (
    <Menu
      anchorEl={props.anchorEl}
      open={props.open}
      onClose={props.onClose}
      // A hover-opened list hangs BESIDE its row, the way a submenu does;
      // every other pick menu drops under its anchor.
      anchorOrigin={
        props.hoverOpened
          ? { vertical: "top", horizontal: "right" }
          : { vertical: "bottom", horizontal: props.alignEnd ? "right" : "left" }
      }
      transformOrigin={{ vertical: "top", horizontal: props.alignEnd ? "right" : "left" }}
      // NOT A MODAL when it was opened by a hover: the pointer has to reach
      // it and leave it again, and the row it came from keeps its focus.
      hideBackdrop={props.hoverOpened}
      disableAutoFocus={props.hoverOpened}
      disableEnforceFocus={props.hoverOpened}
      disableRestoreFocus={props.hoverOpened}
      // The ROOT lets clicks through (there is no backdrop to catch them);
      // the paper takes them back, so the list itself is still clickable.
      sx={props.hoverOpened ? { pointerEvents: "none" } : undefined}
      slotProps={{
        paper: {
          ...(props.hoverOpened ? { onMouseLeave: props.onClose } : null),
          sx: {
            ...(props.hoverOpened ? { pointerEvents: "auto" } : null),
            width: props.width ?? CONTROLS.slots.historyMenu,
            maxWidth: props.width ?? CONTROLS.slots.historyMenu,
            maxHeight: CONTROLS.slots.historyMenuMaxH,
          },
        },
        // NO TOP PADDING on the list: the paper is the scroller, so MUI's
        // own 8px above the filter lay OUTSIDE the sticky box and scrolled
        // away before the box reached the top — it drifted a few pixels and
        // only then stuck. The gap above the field is the box's own padding,
        // which sticks with it.
        list: {
          ref: attachList,
          sx: { pt: 0, ...(props.virtualize ? NO_SCROLL_ANCHOR : null) },
        },
      }}
    >
      {/* The filter, the empty states and the rows are the same in both
          modes — a pick list is its rows, not its popover. The `MenuEmptyRow`
          for an empty list is a DISABLED ROW and not loose text: a menu whose
          only content is a bare <p> announces nothing to a screen reader (and
          is what the Teams spec looks for). */}
      {body}
    </Menu>
  );
}

/** Why everything under it is READ-ONLY — a locked team's boards — or
 *  undefined where it can be edited. The shared editing pieces read it and
 *  stand dead with this reason (`MenuRow`, `ChoiceChip`, `NumberField`,
 *  `ValueRow`, the row bins, grips and notes), so an editor that cannot
 *  save never opens: a change that is dropped on the way to the store looked
 *  made and was lost. A hand-rolled control under
 *  it asks `useEditLock()` itself. */
const EditLockContext = createContext<string | undefined>(undefined);

/** Everything under `why` (when set) is read-only, `why` its reason. */
export function EditLock({ why, children }: { why: string | undefined; children: ReactNode }) {
  return (
    <EditLockContext value={why}>
      <LockZone locked={why != null}>{children}</LockZone>
    </EditLockContext>
  );
}

/** Anything a press can land on: the innermost one under the pointer is
 *  what the press was meant for. */
const PRESSABLE = `${LOCK_DEAD}, button, a[href], input, textarea, select, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="slider"], [role="menuitem"], [tabindex]`;

/** The dead control (`LOCK_DEAD`) a press inside a zone landed on, or null
 *  when it landed on something live or on nothing at all. */
function lockDeadHit(e: SyntheticEvent): Element | null {
  if (!(e.target instanceof Element)) return null;
  const hit = e.target.closest(PRESSABLE);
  return hit != null && e.currentTarget.contains(hit) && hit.matches(LOCK_DEAD) ? hit : null;
}

/**
 * A part of a page that a LOCKED team holds. While
 * `locked`, every control in it that the lock made dead shows the "not
 * allowed" cursor (the `LOCK_ZONE_ATTR` rule in theme.ts), and a press on
 * one pulses the lock glyphs (`pulseLockMarks`) so the user sees why
 * nothing happened. The ONE mechanism for both: `EditLock` is a zone, and a
 * page whose controls are dead by other means (a disabled fieldset, a
 * `disabled` prop) wraps them in one. Laid out as `display: contents`, and
 * always there, so locking never re-mounts or moves what it holds.
 */
export function LockZone({ locked, children }: { locked: boolean; children: ReactNode }) {
  return (
    <Box
      {...{ [LOCK_ZONE_ATTR]: locked ? "" : undefined }}
      sx={{ display: "contents" }}
      onPointerDownCapture={(e) => {
        if (locked && lockDeadHit(e)) pulseLockMarks();
      }}
      // The rule above lets a dead MUI control take the pointer; one drawn
      // as a <div> would still run its click, so the zone stops it here.
      onClickCapture={(e) => {
        if (locked && lockDeadHit(e)?.matches('.Mui-disabled, [aria-disabled="true"]')) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {children}
    </Box>
  );
}

/** THE lock toggle of a stored team, wherever the team is shown — the Teams
 *  page's action row and the Optimizer's header.
 *  Always live: it is the way OUT of a locked team, so it is the one press
 *  the lock never disables. The closed glyph is the one a refused press
 *  pulses (`LockZone`). */
export function TeamLockButton(props: { locked: boolean; onToggle: () => void }) {
  const t = useT();
  const label = props.locked ? t("teams.unlock") : t("teams.lock");
  return (
    <IconLabel label={label} detail={props.locked ? undefined : t("teams.lockTip")}>
      <IconButton
        aria-label={plainName(label)}
        color={props.locked ? "primary" : undefined}
        onClick={props.onToggle}
      >
        {props.locked ? (
          <LockRounded fontSize="small" ref={lockMarkRef} data-testid="lock-mark" />
        ) : (
          <LockOpenRounded fontSize="small" />
        )}
      </IconButton>
    </IconLabel>
  );
}

/** The reason this spot cannot be edited, or undefined when it can. */
export function useEditLock(): string | undefined {
  return use(EditLockContext);
}

/**
 * A menu row that is a VERB, not a subject: "Save as…", "Import from file…",
 * "Move left", "Clear queue". An icon, the verb, and optionally a line saying
 * what it costs or why it is dead.
 *
 * The distinction from `PickMenuRow` is what the row is FOR. A pick row names
 * a saved thing and lines its facts up in columns so a list of them can be
 * scanned; a verb row is one action and has nothing to line up with. Forcing
 * verbs through the pick row would reserve four empty tracks on every "Save
 * as…" in the app.
 *
 * Every row wears an `icon`, so the prop is required:
 * the glyph its verb wears elsewhere, at the theme's one size
 * (`CONTROLS.menuGlyph`). A row that is one VALUE of a list is a
 * `ValueMenuRow`. `trailing` is the row's right edge — a submenu chevron, a
 * count, a `MenuHint`.
 */
export function MenuRow(props: {
  icon: ReactNode;
  label: ReactNode;
  /** The dimmed line under the verb: what it costs, or why it is disabled. */
  detail?: ReactNode;
  /** A hover card beside the row, for what the verb's result means and the
   *  detail line cannot hold. On the row itself, no wrapper: the menu's
   *  arrow keys walk its rows. */
  hover?: ReactNode;
  /** The row's right edge — a chevron for a submenu, a trailing count. */
  trailing?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  /** A verb row is dense unless it carries a detail line, which needs the
   *  height. Stated so a menu mixing the two does not stagger. */
  dense?: boolean;
  /** A verb that destroys (Delete team): the row reads in the error colour,
   *  its icon included — the same red the dialog's committing button wears. */
  destructive?: boolean;
  /** The verb only READS (Copy, open the menu around this): it stays live
   *  under an `EditLock`, where every other row is dead with its reason. */
  reads?: boolean;
  onClick?: (e: ReactMouseEvent<HTMLElement>) => void;
}) {
  const lock = useEditLock();
  const locked = lock != null && !props.reads;
  // A verb in a long pick list filters like its rows; Enter takes only a
  // pick row (a verb's click wants its event).
  const shows = usePickFilter(`${shownText(props.label)} ${shownText(props.detail)}`, undefined);
  const row = (
    <MenuItem
      dense={props.dense ?? (locked ? false : props.detail == null)}
      selected={props.selected}
      disabled={props.disabled || locked}
      onClick={props.onClick}
      sx={
        props.destructive
          ? { color: "error.main", "& .MuiListItemIcon-root": { color: "inherit" } }
          : undefined
      }
    >
      {props.icon != null && <ListItemIcon>{props.icon}</ListItemIcon>}
      <ListItemText
        // A quoted control name (“Stop”) shows blue (docs/wording.md, rule 21).
        primary={hoverMarks(props.label)}
        secondary={locked ? lock : hoverMarks(props.detail)}
        // A menu item never wraps (MUI's default): a detail line longer than
        // the menu was cut at its edge, unreadable. It wraps instead.
        // The label is one size with or without that line (MUI's is larger
        // on a row that is not dense), in the row's colour: a Delete is red.
        slotProps={{
          primary: { variant: "body", component: "span", sx: { color: "inherit" } },
          secondary: { variant: "hint", sx: { whiteSpace: "normal" } },
        }}
      />
      {props.trailing}
    </MenuItem>
  );
  if (!shows) return null;
  if (props.hover == null) return row;
  // `describeChild`: without it the open card's words replace the row's name.
  return (
    <Tooltip describeChild {...cardPlate(props.hover)}>
      {row}
    </Tooltip>
  );
}

/** A `MenuRow` that is one VALUE of a list — a battle mode, a count, a group,
 *  a saved config: `selected` is the one in force, and `PickMark` says it. */
export function ValueMenuRow(
  props: Omit<ComponentProps<typeof MenuRow>, "icon" | "selected"> & { selected: boolean },
) {
  return <MenuRow {...props} icon={<PickMark on={props.selected} />} />;
}

/**
 * A row in the app's own NAVIGATION rail — an icon and a page's name.
 *
 * Not a menu row and not a pick row: the rail is always on screen, its rows
 * are the app's top-level places rather than a list of saved things, and it
 * reads in the app's `label` voice (MUI's list default is a size larger than
 * anything else on screen). It lives here for the same reason the others do:
 * so the rail's geometry is the theme's and not App.tsx's.
 */
export function NavRow(props: {
  /** Absent for a rail of names alone (the stage picker's places). */
  icon?: ReactNode;
  label: ReactNode;
  selected?: boolean;
  onClick: () => void;
  /** The icon alone, the name in its hover. */
  iconOnly?: boolean;
  /** A sentence under the name in the icon-only row's hover. */
  detail?: ReactNode;
}) {
  if (props.iconOnly)
    return (
      <IconLabel label={props.label} detail={props.detail} placement="right" fullWidth>
        <ListItemButton
          selected={props.selected}
          aria-current={props.selected ? "true" : undefined}
          aria-label={typeof props.label === "string" ? props.label : undefined}
          onClick={props.onClick}
          sx={{
            ...ROUNDED,
            mb: CONTROLS.nav.itemGap,
            justifyContent: "center",
            px: 0,
            minHeight: CONTROLS.layout.railItemH,
          }}
        >
          {props.icon}
        </ListItemButton>
      </IconLabel>
    );
  return (
    <ListItemButton
      selected={props.selected}
      // Which row is the current one, for a screen reader (and a spec):
      // the lit background says it only to the eye.
      aria-current={props.selected ? "true" : undefined}
      onClick={props.onClick}
      sx={{ ...ROUNDED, mb: CONTROLS.nav.itemGap }}
    >
      {props.icon != null && (
        <ListItemIcon sx={{ minWidth: CONTROLS.nav.iconSlot }}>{props.icon}</ListItemIcon>
      )}
      <ListItemText primary={props.label} slotProps={{ primary: { variant: "label" } }} />
    </ListItemButton>
  );
}

/**
 * A name over a quieter second line, inside a list row the caller owns.
 *
 * For a row that is NOT a menu item and not a pick row — the chat sidebar's
 * conversations, which swap the name for a rename field in place and host a
 * menu of their own. The pair still has to read in the app's voice rather
 * than MUI's list default, which is a size larger than anything else on
 * screen; naming it here is what keeps that decision in one file.
 */
export function ListRowText(props: { title: ReactNode; detail?: ReactNode }) {
  return (
    <MeasuredHover label={shownText(props.title)}>
      {(ref) => (
        <ListItemText
          primary={props.title}
          secondary={hoverMarks(props.detail)}
          slotProps={{
            primary: { variant: "label", noWrap: true, ref },
            secondary: { variant: "hint" },
          }}
        />
      )}
    </MeasuredHover>
  );
}

/**
 * One option of a `Select` whose rows are more than a word: a name over a
 * block of explanation (the damage-skill picker's description, its per-level
 * book lines, the level it scores at).
 *
 * Deliberately NOT a `MenuRow`: a select option wraps to as many lines as its
 * content needs, where a menu row is one scannable line and a hint. The pair
 * is named here so the two cannot be confused at a call site, and so the
 * wrapping rule lives with the design system rather than in an `sx` on a
 * page.
 */
export function SelectOptionText(props: { title: ReactNode; detail?: ReactNode }) {
  return (
    <ListItemText
      primary={props.title}
      secondary={hoverMarks(props.detail)}
      slotProps={{ secondary: { component: "div" } }}
    />
  );
}

/**
 * ONE ENTRY IS NOT A MENU (`docs/ui-rules.md`): an open menu that holds one
 * row, and does not say why with `oneRow`, writes `ONE_ENTRY_MENU` to the
 * console, and the e2e crash guard (`tests/playwright/fixtures.ts`) fails
 * the spec that opened it. Counted on the DOM, after the rows rendered: a
 * dead verb is a row, a menu's "nothing here" note (`MenuEmptyRow`, no icon
 * and dead) is not. Returns the ref for the menu's list.
 */
function useOneEntryGuard(open: boolean, oneRow: string | undefined, what: string) {
  const ref = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    if (!open || oneRow != null) return;
    const rows = [...(ref.current?.querySelectorAll('[role="menuitem"]') ?? [])].filter(
      (r) => r.getAttribute("aria-disabled") !== "true" || r.querySelector(".MuiListItemIcon-root"),
    );
    if (rows.length === 1) console.error(`${ONE_ENTRY_MENU} ${what}`);
  });
  return ref;
}

/** A menu of VERBS under the button that opens it ("Add step" and the
 *  kinds it can add): its rows are `MenuRow`s. The pick list's sibling for
 *  a list that names actions, not saved things. */
export function VerbMenu(props: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  /** Why it may hold ONE row (`RowMenu`'s `oneRow`). */
  oneRow?: string;
  /** At least this wide (a `CONTROLS.slots` width). */
  minWidth?: number;
  /** Hang off the anchor's RIGHT edge — a ⋯ at the end of a card's head. */
  alignEnd?: boolean;
  children: ReactNode;
}) {
  const open = props.anchorEl != null;
  const list = useOneEntryGuard(open, props.oneRow, "verbs");
  return (
    <Menu
      anchorEl={props.anchorEl}
      open={open}
      onClose={props.onClose}
      {...(props.alignEnd && {
        anchorOrigin: { vertical: "bottom", horizontal: "right" },
        transformOrigin: { vertical: "top", horizontal: "right" },
      })}
      slotProps={{
        list: { ref: list },
        ...(props.minWidth != null && { paper: { sx: { minWidth: props.minWidth } } }),
      }}
    >
      {props.children}
    </Menu>
  );
}

/** The submenu marker: this row opens another list to its right. An icon
 *  rather than a typed "▸" — a glyph from the text font sits on whatever
 *  baseline the platform's fallback face gives it. */
export function SubmenuMark() {
  return <ChevronRightRounded fontSize="small" sx={{ color: "text.secondary" }} />;
}

/** A row that opens ANOTHER list to its right — the one way a menu nests
 *  (the champion menu's Tags, a row's Champion). `children` builds the inner
 *  rows and gets the close of the inner list; a row that should close every
 *  level also calls its host's own close. */
export function SubmenuRow(props: {
  icon: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  children: (closeSub: () => void) => ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <MenuRow
        icon={props.icon}
        label={props.label}
        detail={props.detail}
        trailing={<SubmenuMark />}
        onClick={(e) => setAnchor(e.currentTarget)}
      />
      <Menu
        open={anchor != null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {anchor && props.children(() => setAnchor(null))}
      </Menu>
    </>
  );
}

/** What a menu says when it has nothing to offer: a title and, usually, the
 *  line that says what would put something here. A DISABLED row rather than
 *  loose text, so the menu still has an item to announce.
 *
 *  `PickMenu` renders this itself from its `empty` / `noMatch` props; this is
 *  for the menus that are not pick lists but still run dry. */
export function MenuEmptyRow(props: { label: ReactNode; detail?: ReactNode }) {
  // No icon: nothing to act on — an empty menu's note, not a verb.
  return <MenuRow icon={null} disabled label={props.label} detail={props.detail} />;
}

/** A footer row under a pick list's divider — an icon, a verb, and a line
 *  saying what it costs ("removes 3 runs, keeps the locked one").
 *
 *  The same shape as `MenuRow`, named for where it sits: a footer is never
 *  dense, because it is the one row a reader has to find after a long list. */
export function PickMenuFooterRow(props: {
  icon: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <MenuRow
      dense={false}
      destructive={props.destructive}
      icon={props.icon}
      label={props.label}
      detail={props.detail}
      disabled={props.disabled}
      onClick={props.onClick}
    />
  );
}

/**
 * The one dialog anatomy: a title, an optional lead line under it, a body,
 * and a footer where exactly ONE action commits.
 *
 * Assembled at each call site before this existed, which is how the fight
 * archive ended up with no header idiom and the confirm dialog with two
 * outlined buttons of equal weight — nothing in the frame said which one the
 * dialog was FOR.
 *
 * The footer's rule: `action` is the committing button and it is the filled
 * one (`primary`, or `error` where it destroys); everything else is quieter
 * but still visibly a BUTTON — outlined, never a bare text link.
 * Cancel sits leftmost, since the eye leaves on the right.
 */
export function AppDialog(props: {
  open: boolean;
  onClose: () => void;
  /** The dialog's name. A node, not just a string: the About box sets its
   *  version beside the name on one baseline. Omit it entirely where the body
   *  names itself (the champion table carries a `CollectionHeader`). */
  title?: ReactNode;
  /** One line under the title, before the body. */
  lead?: ReactNode;
  /** How much room the dialog's content needs, by KIND rather than by MUI's
   *  t-shirt letters, so a call site cannot re-decide how wide a question is:
   *
   *   - `confirm` — a question and two buttons;
   *   - `form` — a few fields, or a manager's list of rows;
   *   - `browse` — something read or moved through (the About box);
   *   - `board` — a grid of cards read SIDE BY SIDE;
   *   - `subject` — the Optimizer's subject dialog: a pick list beside a
   *     portrait GRID, so it is as wide as seven of that grid's cells;
   *   - `pick` — a list you PICK FROM, at the pick row's own width
   *     (`slots.historyMenu`, computed from its tracks). A dialog holding
   *     the same rows a menu would is as wide as those rows and no wider;
   *   - `picture` — a drawing of its own size (the mastery trees): the
   *     frame fits it, never wider;
   *   - `wide` — a whole collection (the champion table). */
  size?: "confirm" | "form" | "pick" | "subject" | "browse" | "board" | "picture" | "wide";
  /** The body scrolls inside a FIXED box rather than resizing the window —
   *  for a dialog whose content changes size as you move through it. */
  fixedBodyHeight?: boolean;
  /** Rules above and below the body — for a body that scrolls under a title
   *  which must stay put. */
  dividers?: boolean;
  /** Extra sx for the body, where a dialog lays its own content out. */
  bodySx?: object;
  /** As tall as the WINDOW allows, at least `dialog.browseH`:
   *  a big window shows more, a small one scrolls inside. Sized
   *  by the window and never by the content, for a dialog whose content
   *  changes under the user (the stage picker swaps its line-up on every
   *  slider step) — sized to content, its footer moved with each step. The
   *  body is then a flex column that fills the plate. */
  tall?: boolean;
  children: ReactNode;
  /** A quiet line at the FOOT, left of the buttons — a standing instruction
   *  ("click a name to rename it") that belongs with the controls it explains
   *  rather than above the list. */
  footerHint?: ReactNode;
  /** A control that lives in the footer beside the buttons (the stage
   *  picker's favourite star, the copy dialog's "which cards" menu). Rare: a
   *  footer is for leaving or committing.
   *
   *  A CONTROL, never a sentence — `footerHint` is the sentence, and it
   *  dresses its child as hint text. Where there is no hint this takes the
   *  hint's leftmost place, so a footer's one extra control sits away from
   *  the buttons whether or not a line accompanies it — or, with
   *  `footerControlFills`, is stretched to take all of that room itself. */
  footerControl?: ReactNode;
  footerControlFills?: boolean;
  /** Quieter buttons, left of the committing one. */
  secondaryActions?: ReactNode;
  /** The one committing action. */
  action?: {
    label: ReactNode;
    onClick: () => void;
    disabled?: boolean;
    /** Destroys something — the button goes red. */
    destructive?: boolean;
    autoFocus?: boolean;
    /** Why it is dead, for the hover a disabled button swallows. */
    disabledReason?: string;
    /** A RESERVED width, for a press whose word changes with what is on
     *  screen ("OK" / "New" / "Update"): sized to its widest, so the button
     *  does not resize under the pointer as the answer changes. */
    fixedWidth?: number;
  };
  /** The way out. Defaults to "Cancel"; pass a label to rename it, or
   *  `false` where the only way out is the action itself. */
  cancel?: { label?: ReactNode; disabled?: boolean } | false;
  /** Refuse Escape and the click outside — for a dialog whose action is
   *  RUNNING and would be orphaned by dismissing its own progress. */
  keepOpen?: boolean;
  /** How the frame arrives and leaves. MUI's own fade is the default and is
   *  what almost every dialog wants; the About box passes its own so it can
   *  fly to and from the app name that opens it. Its props ride along in
   *  `transitionProps` — MUI 9 takes both through the `transition` slot. */
  transition?: NonNullable<DialogProps["slots"]>["transition"];
  transitionProps?: Record<string, unknown>;
}) {
  const t = useT();
  const size = props.size ?? "confirm";
  const action = props.action;
  const commit = action != null && (
    <Button
      variant={action.destructive ? "destructive" : "primary"}
      autoFocus={action.autoFocus}
      disabled={action.disabled}
      onClick={action.onClick}
      sx={action.fixedWidth != null ? { width: action.fixedWidth } : undefined}
    >
      {action.label}
    </Button>
  );
  return (
    <Dialog
      open={props.open}
      onClose={props.keepOpen ? undefined : props.onClose}
      // Only passed when a caller brought one: an explicit `undefined` slot
      // is still a slot, and MUI would render no transition at all rather
      // than falling back to its own fade. Its props ride the ONE `slotProps`
      // below — a second `slotProps` there replaced these whole, and the
      // About box never heard it had closed.
      {...(props.transition != null ? { slots: { transition: props.transition } } : null)}
      maxWidth={
        size === "confirm"
          ? "xs"
          : size === "form"
            ? "sm"
            : size === "browse" || size === "pick"
              ? "md"
              : size === "subject"
                ? "lg"
                : size === "board"
                  ? "lg"
                  : "xl"
      }
      // `pick` is the one size named by a MEASURED width rather than by
      // MUI's t-shirt letters: it is the pick row's own, so the frame and
      // the rows in it cannot drift apart.
      slotProps={{
        ...(props.transition != null && { transition: props.transitionProps as never }),
        ...(size === "pick"
          ? { paper: { sx: { maxWidth: CONTROLS.slots.historyMenu } } }
          : size === "subject"
            ? { paper: { sx: { maxWidth: CONTROLS.slots.subjectDialog } } }
            : props.tall
              ? // `height: 100%` meets the paper's own window cap, so the
                // plate is exactly as tall as the window lets it be.
                { paper: { sx: { height: CONTROLS.fill, minHeight: CONTROLS.dialog.browseH } } }
              : null),
      }}
      fullWidth={size !== "picture"}
    >
      {/* A name in the title ("Delete Bambam?") wears its look (`markName`). */}
      {props.title != null && (
        <DialogTitle>
          {typeof props.title === "string" ? nameMarks(props.title) : props.title}
        </DialogTitle>
      )}
      <DialogContent
        dividers={props.dividers}
        sx={{
          ...(props.fixedBodyHeight ? { height: CONTROLS.dialog.browseH } : null),
          ...props.bodySx,
        }}
      >
        {props.lead != null && (
          <Typography variant="hint" sx={{ display: "block", pb: CONTROLS.dialog.bodyTop }}>
            {props.lead}
          </Typography>
        )}
        {props.children}
      </DialogContent>
      {/* ONE HEIGHT whatever the footer carries.
          A footer holding only Cancel is a button tall; one that also
          carries a control is as tall as that control, and a dialog whose
          tabs differ in what they put here changed size as you moved
          between them. Reserved, so it cannot. */}
      <DialogActions sx={{ minHeight: CONTROLS.footerRow }}>
        {props.footerHint != null && (
          <Typography
            variant="hint"
            sx={{ mr: "auto", pl: CONTROLS.dialog.footerInset, color: "text.secondary" }}
          >
            {props.footerHint}
          </Typography>
        )}
        {props.footerControl != null && (
          <Box
            // FLEX, always: a block box adds its child's line leading on top
            // of the child, so a toggle group in here stood the whole footer
            // 8px taller than one holding buttons alone — and a dialog whose
            // tabs differ in what they put here changed size between them.
            sx={{
              display: "flex",
              alignItems: "center",
              ...(props.footerControlFills
                ? { flex: 1 }
                : props.footerHint == null
                  ? { mr: "auto" }
                  : null),
            }}
          >
            {props.footerControl}
          </Box>
        )}
        {/* `keepOpen` disables the way out too. It refused Escape and the
            backdrop but left the Cancel BUTTON live, so the dialog it was
            meant to pin open could still be dismissed out from under a render
            in flight — by the most obvious control on it. The one caller
            happened to pass `cancel.disabled` as well; the next would not,
            and stating one fact twice is how the two drift apart. */}
        {props.cancel !== false && (
          <Button disabled={props.cancel?.disabled || props.keepOpen} onClick={props.onClose}>
            {(props.cancel?.label as ReactNode) ?? t("common.cancel")}
          </Button>
        )}
        {props.secondaryActions}
        {/* The committing button is the filled one, so a glance says which of
            the footer's buttons the dialog is FOR. Wrapped where it is dead:
            a disabled button swallows its own hover, and "why can't I press
            this" is exactly when the reason is wanted. */}
        {action?.disabledReason != null && action.disabled ? (
          <Explainer wrap tip={action.disabledReason}>
            {commit}
          </Explainer>
        ) : (
          commit
        )}
      </DialogActions>
    </Dialog>
  );
}

/** sx fragment: the outlined box — hairline divider frame + theme radius.
 *  The `border: 1 / borderColor: "divider" / borderRadius: 1` trio pages
 *  kept hand-rolling, named once. Compose with a `CONTROLS.pad` step. */
export const FRAMED = { border: 1, borderColor: "divider", borderRadius: 1 } as const;

/** sx fragment: the hairline ABOVE a row that closes a block — a footer's
 *  rule, the same one `AppDialog` draws over its own. Named here so a
 *  surface that has to draw its own footer (the subject dialog's champion
 *  tab, whose committing press has to sit where the live ticks are) wears
 *  the frame's rule rather than a hand-rolled line beside it. */
export const RULED_TOP = { borderTop: 1, borderColor: "divider" } as const;

/** The height of what a card pins above its body (`Card`'s head, and an
 *  outer card's around it), on the card's body. */
const CARD_HEAD_H = "--rm-card-head-h";

/** Where a pinned head stands in its scroll box: under the page's head band
 *  (`--rm-band-h`, `HeadBand`) and under the heads of the cards around it
 *  (`--rm-card-head-h`). A scroll box of its own sets both to 0
 *  (`SCROLL_OWN`): what it holds sticks to its own top. */
export const STICKY_TOP = `calc(var(--rm-band-h, 0px) + var(${CARD_HEAD_H}, 0px))`;

/** The ground a pinned head paints: the card's inside a card, the page's
 *  elsewhere. */
export const STICKY_GROUND = "var(--rm-sticky-ground, var(--mui-palette-background-default))";

/** sx fragment: a scroll box of its own. What sticks in it sticks to its
 *  top, not under the page's band or an outer card's head. */
export const SCROLL_OWN = { "--rm-band-h": "0px", [CARD_HEAD_H]: "0px" } as const;

/** A card's head block: sticky under the page's band and the heads around
 *  it, on the card's own opaque ground. It keeps a padding of its own
 *  (`CONTROLS.pad.box`) above and the card's row gap below, both painted, so
 *  nothing shows through around it once it pins; the rest of the card's top
 *  padding stays outside and scrolls away. At rest the title stands where
 *  the card's padding puts it. Over the body, under the corners. */
const CARD_HEAD_STICKY = {
  position: "sticky",
  top: `calc(var(--rm-band-h, 0px) + var(${CARD_HEAD_H}, 0px))`,
  zIndex: 2,
  bgcolor: "background.paper",
  mt: -CONTROLS.pad.box,
  pt: CONTROLS.pad.box,
} as const;

/** A card's body: what sticks in it paints the card's ground. */
const CARD_BODY_STICKY = {
  "--rm-sticky-ground": "var(--mui-palette-background-paper)",
} as const;

/**
 * sx fragments: a framed box that SCROLLS — as two pieces, because the frame
 * must not be the scroller.
 *
 * A scrollbar renders between the padding box and the border, so scrolling
 * the framed box itself rides the thumb against the gold edge and through its
 * rounded corners (the champion table). Framing the
 * OUTSIDE and scrolling an inner pane gives the bar a lane of its own; the
 * host's 1px padding keeps it off the border it sits beside.
 *
 * `FRAMED_SCROLL_HOST` goes on the outer box (add its height — a fixed one,
 * or `FLEX_FILL` inside a filled column), `SCROLL_PANE` on the single child
 * that holds the content.
 */
export const FRAMED_SCROLL_HOST = {
  ...FRAMED,
  overflow: "hidden",
  display: "flex",
  p: "1px",
  // It clips: the pane inside stops with it (`SCROLL_END`).
  "--rm-end": "0px",
  ...SCROLL_OWN,
} as const;

/** An element's inner width in px, kept as it changes; 0 until it is there.
 *  A callback ref, so one mounted late (behind a loading state) counts. */
export function useElementWidth() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

/** The page body's scroll timeline (`App.tsx`), for `PAGE_END`. */
export const PAGE_TIMELINE = "--rm-page";
/** Set by `watchPageEnds` on a scroll box whose content fits again. */
export const SCROLL_FITS = "data-scroll-fits";

/**
 * THE PAGE'S GAPS, held to what fits NOW. A scroll box at the page's foot
 * adds its end gap while its scroll timeline runs (`SCROLL_END`), and
 * the gap is room the content then has to scroll through: shrunk to within
 * one gap of fitting, the content would keep the box scrolling by that much,
 * as a running timeline holds itself. So every box whose gap timeline has
 * started (`animationstart`) is watched, its own size and what it holds,
 * and while its content fits without the gap, `SCROLL_FITS` takes the
 * animation off; it comes back once the content outgrows the box. Installed
 * once by the app; returns its own removal.
 */
export function watchPageEnds(): () => void {
  try {
    // A length, so a box reads its gap in px (`--rm-end`).
    window.CSS.registerProperty({
      name: "--rm-end",
      syntax: "<length>",
      inherits: true,
      initialValue: "0px",
    });
  } catch {
    // Registered already (a second install, a hot reload).
  }
  /** What each watched element belongs to, and each scroll box's watched. */
  const ownerOf = new WeakMap<Element, HTMLElement>();
  const watchedOf = new Map<HTMLElement, Set<Element>>();
  const check = (box: HTMLElement) => {
    if (!box.isConnected) {
      for (const el of watchedOf.get(box) ?? []) ro.unobserve(el);
      watchedOf.delete(box);
      return;
    }
    const gap = parseFloat(getComputedStyle(box).getPropertyValue("--rm-end")) || 0;
    // While the gap is on, it is part of what overflows.
    const over = box.scrollHeight - box.clientHeight;
    if (box.hasAttribute(SCROLL_FITS)) {
      if (over > 0) box.removeAttribute(SCROLL_FITS);
    } else if (over <= gap) box.setAttribute(SCROLL_FITS, "");
  };
  const ro = new ResizeObserver((entries) => {
    const boxes = new Set<HTMLElement>();
    for (const e of entries) {
      const box = ownerOf.get(e.target);
      if (box) boxes.add(box);
    }
    boxes.forEach(check);
  });
  const watch = (el: Element, box: HTMLElement) => {
    const set = watchedOf.get(box) ?? new Set<Element>();
    watchedOf.set(box, set);
    if (set.has(el)) return;
    set.add(el);
    ownerOf.set(el, box);
    ro.observe(el);
    // A box that lays out nothing itself (`display: contents`) never
    // resizes: what it holds does.
    if (getComputedStyle(el).display === "contents") {
      mo.observe(el, { childList: true });
      for (const c of el.children) watch(c, box);
    }
  };
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const box = ownerOf.get(r.target as Element);
      if (!box) continue;
      for (const n of r.addedNodes) if (n instanceof Element) watch(n, box);
      check(box);
    }
  });
  // A spill can shrink with no watched box resizing (a transform, a style
  // set deep inside): a style or class change under a watched box, or a
  // transition's end, checks every box again, at most once a frame.
  let queued = 0;
  const recheck = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      [...watchedOf.keys()].forEach(check);
    });
  };
  const styled = new MutationObserver(recheck);
  const started = (e: AnimationEvent) => {
    if (e.animationName !== "rmScrollFoot" && e.animationName !== "rmPageEnd") return;
    const el = e.target as HTMLElement;
    // A `PAGE_END` box spills; the page body is what scrolls.
    const box = /auto|scroll/.test(getComputedStyle(el).overflowY)
      ? el
      : el.closest<HTMLElement>("[data-page-body]");
    if (!box) return;
    for (const w of [box, el, ...el.children]) watch(w, box);
    mo.observe(el, { childList: true });
    styled.observe(box, { subtree: true, attributeFilter: ["style", "class"] });
    check(box);
  };
  document.addEventListener("animationstart", started);
  document.addEventListener("transitionend", recheck);
  return () => {
    document.removeEventListener("animationstart", started);
    document.removeEventListener("transitionend", recheck);
    cancelAnimationFrame(queued);
    ro.disconnect();
    mo.disconnect();
    styled.disconnect();
  };
}

/** sx fragment for a box that scrolls on its own beside others, and grows
 *  on a phone instead: there the page is the one box that scrolls
 *  (`docs/ui-rules.md`, "One vertical scrollbar in a stack"). */
export const PHONE_GROWN = {
  // `clip`, not `hidden`: it scrolls on neither axis, so a sticky head
  // inside still pins to the page.
  overflowX: "clip",
  overflowY: "visible",
  height: "auto",
  maxHeight: "none",
  flex: "none",
} as const;
export const PHONE_GROWS = { [`html[${TOUCH_ATTR}] &`]: PHONE_GROWN } as const;

/**
 * A box that scrolls, and its end: never a fade (`docs/ui-rules.md`, "One
 * vertical scrollbar in a stack") — its scrollbar and a row cut at its edge
 * say "more", the gap at its end says "the end".
 *
 * It keeps the PAGE'S GAPS (`docs/ui-rules.md`): the page body stops
 * one gap (`--rm-end`) above the window's edge, and a scroll box at the
 * page's foot reaches into that gap, so its bar runs to the edge, and ends
 * its content with the same gap inside, only while it scrolls. At the foot
 * of a card whose body scrolls it does the same with the card's padding
 * (`cardScrollEnd`); in any other card, a framed host or another scroll box
 * `--rm-end` is 0 and none of this happens. A box that is not the last of its column must not carry it
 * (it would reach into what follows), nor a box with a `height` (a negative
 * margin cannot stretch it); a flex column whose last card takes what is
 * left adds `FILL_COLUMN_END`. `watchPageEnds` stops it scrolling as soon
 * as what it holds fits again.
 */
export const SCROLL_END = {
  ...SCROLL_OWN,
  animation: "rmScrollFoot linear both",
  animationTimeline: "scroll(self)",
  [`&[${SCROLL_FITS}]`]: { animation: "none" },
  // Doubled: a `Stack` zeroes its children's margins.
  "&&": { mb: "calc(-1 * var(--rm-end, 0px))" },
  "& > *": { "--rm-end": "0px" },
} as const;

/**
 * sx fragment for a card whose body takes the height it is given and scrolls
 * (a `Card fill`, the moves card): the card is a scroll area, so a scroll
 * box at its foot keeps its bar down to the card's frame and ends what it
 * holds with the card's bottom padding (`pad`, theme spacing) inside, seen
 * only once scrolled to the end, as a scroll box at the page's foot does
 * with the page's gap (`SCROLL_END`). A box with more of the card
 * below it (a footer, an Add button) keeps 0 and stops at its holder.
 */
export const cardScrollEnd = (pad: number) =>
  ({
    "--rm-end": (t: Theme) => t.spacing(pad),
    "& :not(:last-child)": { "--rm-end": "0px" },
  }) as const;

/** sx fragment for a box that, when it does not fit, spills past the page
 *  and makes the page body scroll (not a scroll box of its own): while the
 *  page scrolls, it ends with the page's gap under what it holds. */
export const PAGE_END = {
  animation: "rmScrollFoot linear both",
  animationTimeline: PAGE_TIMELINE,
  [`[${SCROLL_FITS}] &`]: { animation: "none" },
} as const;

export const SCROLL_PANE = { flex: 1, minWidth: 0, overflow: "auto", ...SCROLL_END } as const;

/**
 * sx fragment: a COLUMN that carries its own vertical overflow — it fills the
 * height its host gives it and scrolls inside that, instead of growing and
 * scrolling something further up.
 *
 * The distinction matters wherever a page is built to fit the window: a
 * column that sizes to its content pushes the app shell's own `overflow:
 * auto` into a page-level scrollbar, and then the whole screen moves —
 * headers, tab strips and all — because one panel in it got long (the optimizer's run rail
 * with two teams expanded).
 *
 * No `overscrollBehavior: contain`: Chromium (WebView2) honours it on a
 * scroll box that has nothing to scroll, so a column as tall as its content,
 * standing in a box that does scroll, ate every wheel turn over it ("What
 * happened" moved only by dragging its bar). Nothing scrolls in a scroll box
 * (`docs/ui-rules.md`, "One vertical scrollbar in a stack"), so a wheel that
 * reaches the end has no box behind it to move anyway.
 */
export const SCROLL_COLUMN = {
  minHeight: 0,
  overflowY: "auto",
  ...SCROLL_END,
} as const;

/** sx fragment for a `SCROLL_COLUMN` that is a flex column whose last card
 *  takes what the others leave (`Card grow`, a rail's last card): that card
 *  stops one page gap above the window's edge, and the gap gives way first
 *  when room runs short, so it never makes the column scroll. Only in a
 *  column spaced by margins (a `Stack`'s `spacing`): a flex `gap` would add
 *  one more before it. */
export const FILL_COLUMN_END = {
  // Hidden: room only, never a box the browser sees move (a layout shift).
  "&::after": { content: '""', flex: "0 1 var(--rm-end, 0px)", visibility: "hidden" },
} as const;

/** Scroll positions kept for the session, by name (`useKeptScroll`). */
const keptScrolls = new Map<string, number>();

/**
 * A box that KEEPS ITS SCROLL under `name` across a remount (a tab switch)
 * or a rebuild (`again`: the Optimizer's champion switch). The last scroll
 * the USER made is remembered, and the box is put back there as soon as its
 * content is tall enough — clamped where it never gets that tall. A rebuild
 * passes through a shorter frame (a skeleton, an empty table), so the
 * writes the browser's own clamping makes during the settle are not
 * remembered as the user's. No name: nothing is kept.
 */
export function useKeptScroll(name: string | undefined, again?: unknown) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const settlingRef = useRef(false);
  useLayoutEffect(() => {
    const want = name ? (keptScrolls.get(name) ?? 0) : 0;
    if (!box || want === 0) return;
    let frames = 0;
    let raf = 0;
    settlingRef.current = true;
    const settle = () => {
      const max = Math.max(0, box.scrollHeight - box.clientHeight);
      if (max >= want || frames++ > 30) {
        box.scrollTop = Math.min(want, max);
        settlingRef.current = false;
        return;
      }
      box.scrollTop = max;
      raf = requestAnimationFrame(settle);
    };
    settle();
    return () => {
      cancelAnimationFrame(raf);
      settlingRef.current = false;
    };
  }, [box, name, again]);
  const onScroll = useCallback(
    (e: SyntheticEvent<HTMLElement>) => {
      if (name && !settlingRef.current) keptScrolls.set(name, e.currentTarget.scrollTop);
    },
    [name],
  );
  return [setBox, onScroll] as const;
}

/** The width of a scrollbar as the theme draws it (`*::-webkit-scrollbar`,
 *  `src/theme.ts`): the room a column's bar takes in the gap beside it. */
const GUTTER = CONTROLS.scrollbar.size;

/**
 * sx fragment for the box that gives a ROW OF COLUMNS its height
 * (`docs/ui-rules.md`, "Each column scrolls on its own"): a tab's scroll box
 * (`SCROLL_COLUMN`) or a page's root, with the row (`ColumnsRow`: a
 * `CardGrid` with `columns`, or a row of `ScrollColumn`s) some boxes down.
 * While the row is there, this box and every box between it and the row hand
 * their height down, the row fills it less the page's gap under it (its
 * columns reach into that gap for their bars, `SCROLL_END`), and so this box
 * never scrolls: the columns do. Without the row (one lane, a phone) nothing
 * changes and this box scrolls what it holds as one.
 *
 * The row marks the boxes on its way up (`ColumnsRow`): a `:has()` rule
 * finding them instead made every tab switch inside such a box three times
 * slower.
 */
export const COLUMNS_HOST = {
  "&[data-columns-host]": { flex: "1 1 0", display: "flex", flexDirection: "column" },
  "&[data-columns-host] > *": { flexShrink: 0 },
  "& [data-columns-path]": {
    flex: "1 1 0",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    // The page's gap, which a scroll box zeroes for what it holds.
    "--rm-end": "inherit",
  },
  "& [data-board-lanes]": { flex: "1 1 0", minHeight: 0, mb: "var(--rm-end, 0px)" },
  // The last column's bar stands in the page's padding beside this box
  // (`ScrollColumn`): the box reaches into it, its padding taking the bar.
  "&[data-columns-host][data-columns-host]": { mr: `-${GUTTER}px`, pr: `${GUTTER}px` },
} as const;

/** How many `ColumnsRow`s mark each box: a board's bands share their host
 *  and the boxes up to it, so a mark goes only with the last row on it. */
const columnMarks = new Map<string, WeakMap<HTMLElement, number>>(
  ["data-columns-host", "data-columns-path"].map((attr) => [attr, new WeakMap()]),
);

/** A ROW OF COLUMNS (`ScrollColumn`s side by side): it marks the boxes
 *  between it and the box that scrolls above it, which hands it its height
 *  when it carries `COLUMNS_HOST`. */
export function ColumnsRow(props: { children: ReactNode; sx?: SxProps<Theme> }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const host = row && scrollParent(row);
    if (!row || !host) return;
    const marked: [HTMLElement, string][] = [[host, "data-columns-host"]];
    for (let p = row.parentElement; p && p !== host; p = p.parentElement)
      marked.push([p, "data-columns-path"]);
    for (const [el, attr] of marked) {
      const marks = columnMarks.get(attr)!;
      marks.set(el, (marks.get(el) ?? 0) + 1);
      el.setAttribute(attr, "");
    }
    return () => {
      for (const [el, attr] of marked) {
        const marks = columnMarks.get(attr)!;
        const left = (marks.get(el) ?? 1) - 1;
        marks.set(el, left);
        if (left === 0) el.removeAttribute(attr);
      }
    };
  }, []);
  return (
    <Box ref={ref} data-board-lanes="" sx={props.sx}>
      {props.children}
    </Box>
  );
}

/** Told to the one card of a `ScrollColumn`: the name its body's scroll is
 *  kept under ("" none). null: the card is not alone in a column. */
const LoneInColumnContext = createContext<string | null>(null);

/**
 * ONE COLUMN of a page that has more than one (`docs/ui-rules.md`, "Each
 * column scrolls on its own"): it scrolls on its own, only where its cards
 * do not fit, and it keeps its scroll under `keep`. Its bar's gutter stands
 * in the gap to its right (the page's padding for the last column): the
 * column reaches that far past its track, so every card of a board is as
 * wide as its track and the cards line up. A row of these in a flex box
 * gives each a basis of 0: a column with a gutter adds it back. A column of
 * ONE card keeps no gutter and hands the scroll to that card: the column
 * clips, the card shrinks to it, and `Card` scrolls its body under its
 * title row, its bar inside its frame (`LoneInColumnContext`). That card stops one page gap above the
 * window's edge; a column of several reaches into the gap (`SCROLL_END`).
 * It counts its children: hand it the cards, never one fragment of them.
 */
export function ScrollColumn(props: { children: ReactNode; keep?: string; lane?: number }) {
  // eslint-disable-next-line @eslint-react/no-children-to-array -- a column of one card is told so
  const lone = Children.toArray(props.children).length === 1;
  const [keepBox, keepScroll] = useKeptScroll(lone ? undefined : props.keep);
  return (
    <Box
      ref={keepBox}
      onScroll={keepScroll}
      data-board-lane={props.lane}
      sx={{
        ...SCROLL_COLUMN,
        display: "flex",
        flexDirection: "column",
        gap: `${CONTROLS.layout.boardGap}px`,
        "& > *": { flexShrink: 0 },
        ...(lone
          ? {
              overflowY: "hidden",
              animation: "none",
              "&&": { mb: 0 },
              "& > *": { flex: "0 1 auto", minHeight: 0, display: "flex", flexDirection: "column" },
              // A box a page wraps its card in (a test id, a hide) shrinks
              // with it, or the card overflows the column uncut and its
              // body never gets a scrollbar.
              "& :has([data-lone-card])": {
                flex: "0 1 auto",
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
              },
            }
          : {
              scrollbarGutter: "stable",
              // Tripled: past a row's own `& > *` and `:first-of-type`.
              "&&&": { mr: `-${GUTTER}px`, flexBasis: `${GUTTER}px` },
            }),
      }}
    >
      <LoneInColumnContext value={lone ? (props.keep ?? "") : null}>
        {props.children}
      </LoneInColumnContext>
    </Box>
  );
}

/** ONE label · value row of a rail card (the Optimizer's Run card, the
 *  Battle screen's Run and Record cards): the label in the hint voice on the
 *  left, the value on the right. `valueColor` is the quiet attention cue for
 *  a value that needs one (a stale Last gain).
 *
 *  ONE LINE, whatever the value: its digits are
 *  tabular, so a ticking number keeps its width, and a value too long for
 *  the row ellipses. Its hover is ONE plate: the whole value while it is
 *  cut, over the `tip` where the value has one — never two plates. */
export function RailRow({
  label,
  value,
  valueColor,
  info,
  tip,
}: {
  label: string;
  value: string;
  valueColor?: string;
  /** What the row counts, behind an ⓘ beside its label (`InfoTip`). */
  info?: ReactNode;
  /** Sentences about the value, in its hover. */
  tip?: ReactNode;
}) {
  return (
    <RailLine label={label} info={info}>
      <RailValue text={value} color={valueColor} tip={tip} />
    </RailLine>
  );
}

/** A rail row's FRAME (`RailRow`): the label in the hint voice on the left,
 *  its ⓘ where it has one, and whatever the value side holds on the right
 *  in one line — a `RailValue`, or one with a bar or fixed figure tracks
 *  beside it (the Record card's Time left and Now trying). */
export function RailLine({
  label,
  info,
  children,
}: {
  label: string;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack
      direction="row"
      sx={{
        // The value sits on the label's
        // track, beside its label — never flung to the row's far end.
        justifyContent: "flex-start",
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        // Rows stacked share one label track; a row alone needs none.
        "&:not(:only-child) > :first-of-type": { minWidth: CONTROLS.layout.railLabelW },
      }}
    >
      <Typography variant="hint" sx={{ flex: "none" }}>
        {label}
        {info != null && <InfoTip tip={info} wide />}
      </Typography>
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          justifyContent: "flex-start",
          gap: CONTROLS.gap.toolbar,
          minWidth: 0,
        }}
      >
        {children}
      </Stack>
    </Stack>
  );
}

/** A rail row's VALUE on one line (`RailRow`): tabular digits, an ellipsis
 *  where it is too long, and one hover — the whole text while it is cut,
 *  over the `tip` where there is one (the `useCutText` stack). */
export function RailValue({
  text,
  color,
  tip,
}: {
  text: ReactNode;
  color?: string;
  tip?: ReactNode;
}) {
  const { measure, cut } = useCutText();
  return cut && typeof text === "string" ? (
    <IconLabel bare label={text} detail={tip}>
      <Typography ref={measure} variant="tint" sx={{ ...RAIL_VALUE, color }}>
        {text}
      </Typography>
    </IconLabel>
  ) : (
    <Explainer tip={tip}>
      <Typography ref={measure} variant="tint" sx={{ ...RAIL_VALUE, color }}>
        {text}
      </Typography>
    </Explainer>
  );
}

/** A rail value's one line: tabular digits, ellipsed at the row's edge. */
const RAIL_VALUE = {
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  ...TABULAR,
} as const;

/**
 * sx fragments: the KEYBOARD CURSOR's ring on a virtualized list — shared by
 * every selectable collection (the champion table, the gear grid), so the
 * mark a cursor wears cannot drift between them.
 *
 * The ring is painted by the FOCUSED scroll pane on the row (or card) marked
 * `data-cursor` — a virtualized row cannot hold focus itself, since it
 * unmounts as it scrolls out. `:focus-visible`, so a mouse click (which also
 * focuses the pane and sets the cursor) shows no ring until a key is pressed.
 * Inset by its own width: the ring must never grow a row. The ACCENT colour,
 * like every focus mark (the near-white ring a
 * Shift-click lit was "always just ugly"); it also agrees with a row that
 * already frames itself in the accent, where a white one read as a glitch.
 */
const CURSOR_RING = {
  outline: `${CONTROLS.focusRing}px solid`,
  outlineColor: "primary.main",
  outlineOffset: -CONTROLS.focusRing,
} as const;

/** With a cursor, the ring on its row IS the pane's focus mark. */
export const PANE_SX_CURSOR = {
  "&:focus": { outline: "none" },
  '&:focus-visible [data-cursor="true"]': CURSOR_RING,
} as const;

/** Without one (Tab landed on an untouched list) the pane itself shows it. */
export const PANE_SX_NO_CURSOR = { "&:focus-visible": CURSOR_RING } as const;

/** Rows one PageUp / PageDown moves a list's cursor (`listStepKey`). */
const LIST_PAGE = 10;

/**
 * Where ↑ ↓ PageUp PageDown Home End take a SINGLE cursor over `last + 1`
 * rows drawn top to bottom: `at` is the row it sits on (−1 for none — the list then starts at
 * the end the key points to), and the answer is clamped. Null for a key the
 * list does not answer, so the caller leaves the event alone.
 *
 * The shared step for lists where picking one row IS the whole interaction —
 * the battle page's moves, the optimizer's results — as against the champion
 * table's and the gear grid's handlers, which carry multi-select (ranges,
 * Ctrl+A, invert, a context menu) because a row there is something you
 * gather. The PANE holds the focus either way (`PANE_SX_CURSOR`).
 */
export function listStepKey(key: string, at: number, last: number): number | null {
  if (last < 0) return null;
  const clamp = (i: number) => Math.max(0, Math.min(last, i));
  switch (key) {
    case "ArrowUp":
      return at < 0 ? last : clamp(at - 1);
    case "ArrowDown":
      return at < 0 ? 0 : clamp(at + 1);
    // ponytail: a fixed page of rows, not the rows in sight; measure the
    // pane if a list's page ever needs to match its height.
    case "PageUp":
      return at < 0 ? last : clamp(at - LIST_PAGE);
    case "PageDown":
      return at < 0 ? 0 : clamp(at + LIST_PAGE);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/**
 * A single-pick list that walks by key (`docs/ui-rules.md`, "Every list you
 * select in walks by key"): spread the answer on the PANE that holds the
 * rows. ↑ ↓ PageUp PageDown Home End move the pick (`listStepKey`), Delete
 * asks `remove` about the picked row, and the picked row — the one marked
 * `data-cursor="true"` — scrolls into sight. A key typed in a field inside
 * the pane is the field's.
 */
export function useListKeys<Id, E extends HTMLElement = HTMLDivElement>(
  ids: readonly Id[],
  picked: Id | null,
  pick: (id: Id) => void,
  remove?: (id: Id) => void,
) {
  const ref = useRef<E | null>(null);
  useCursorIntoView(ref, picked);
  return {
    ref,
    tabIndex: 0,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (!fromPane(e) || inTextField(e.target)) return;
      if (e.key === "Delete") {
        if (remove && picked != null) {
          e.preventDefault();
          remove(picked);
        }
        return;
      }
      const next = cardStepKey(e.key, picked == null ? -1 : ids.indexOf(picked), ids.length - 1);
      if (next == null) return;
      e.preventDefault();
      pick(ids[next]!);
    },
  };
}

/** `listStepKey` for cards that wrap left to right: ← → step like ↑ ↓.
 *  ponytail: ↑ ↓ step one card, not one grid row; measure the columns if a
 *  grid ever needs to move by row. */
export function cardStepKey(key: string, at: number, last: number): number | null {
  const k = key === "ArrowLeft" ? "ArrowUp" : key === "ArrowRight" ? "ArrowDown" : key;
  return listStepKey(k, at, last);
}

/** Scrolls the row marked `data-cursor="true"` inside `ref` into sight
 *  whenever the cursor `at` moves. */
export function useCursorIntoView(ref: { readonly current: HTMLElement | null }, at: unknown) {
  useEffect(() => {
    ref.current?.querySelector('[data-cursor="true"]')?.scrollIntoView({ block: "nearest" });
  }, [ref, at]);
}

/** A key pressed in the pane's own rows — not in a menu or dialog it opened:
 *  React bubbles a portal's events through the pane, though its DOM is
 *  elsewhere, so ↑ ↓ in a row's menu would walk the list beneath too. */
export const fromPane = (e: ReactKeyboardEvent) => e.currentTarget.contains(e.target as Node);

/** sx fragment: clamp text to N lines AND reserve those N lines whether the
 *  text fills them or not — so cards in a grid whose blurbs differ in length
 *  still line up, and whatever follows the block never moves. */
export function lineClamp(lines: number) {
  return {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: lines,
    overflow: "hidden",
    minHeight: `${lines}lh`,
  } as const;
}

/* A row that depends on the control above it gets NO shape of its own — no
   indent, no hairline. Both were tried on Protect tags and both were wrong
   for the same reason: a panel's rows are a single
   column of aligned labels, and anything that pulls one row out of that
   column reads as a stray fragment rather than as a tie to the row above.
   The DISABLED state and the tip carry the dependency, and they arrive at
   exactly the moment anyone tries the row. */

/** sx fragment: the theme's standard corner rounding, alone (hover rows,
 *  progress strips — rounded things that carry no frame of their own). */
export const ROUNDED = { borderRadius: 1 } as const;

/** sx fragment: the STATUS BADGE shell — hairline frame, badge radius and
 *  badge height. `StatusBadge` is it; the app bar's runner slot borrows it
 *  because it reports the same kind of thing and must not read as a
 *  different species beside the bridge badge — it
 *  stays a Button because it navigates, which a badge never does. */
export const BADGE_FRAME = {
  height: CONTROLS.statusHeight,
  minHeight: CONTROLS.statusHeight,
  border: 1,
  borderColor: "divider",
  borderRadius: CONTROLS.badgeRadius,
  px: 1.1,
} as const;

/** The header pills' one frame — `StatusSwitch` and `StatusAction` share it
 *  so the top bar reads as one row of the same control. */
const STATUS_PILL_SX = {
  ...BADGE_FRAME,
  gap: 0.75,
  flex: "0 0 auto",
  // A disabled pill is still a live READING, so it keeps the frame and the
  // label colour it always had — only the press goes.
  "&.Mui-disabled": { color: "text.secondary", borderColor: "divider" },
} as const;

/** The glyph at a pill's end: what a click does NOW (pause, resume, sync). */
const PILL_GLYPH_SX = { fontSize: CONTROLS.actionGlyph, color: "text.secondary" } as const;

/** sx fragment: a hairline divider edge on one side (panel separations —
 *  the app shell's sidebar and page header, the tab strip's baseline). */
export const EDGE_BOTTOM = { borderBottom: 1, borderColor: "divider" } as const;
export const EDGE_TOP = { borderTop: 1, borderColor: "divider" } as const;
export const EDGE_RIGHT = { borderRight: 1, borderColor: "divider" } as const;

/** A caps section label above a group of rows INSIDE a panel — block-level
 *  with the one standard breathing room, so every in-panel group opens the
 *  same way (was `display:"block", mt, mb` restated per label). */
export function GroupLabel(props: { children: ReactNode }) {
  return (
    <Typography
      variant="caps"
      sx={{ display: "block", mt: CONTROLS.gap.toolbar, mb: CONTROLS.gap.wrap }}
    >
      {props.children}
    </Typography>
  );
}

// ---------------------------------------------------------------------------
// Confirmation: ONE dialog for every gesture that
// destroys something big — deleting a saved thing (a config, a preset, a plan,
// a run), clearing a list, resetting a panel or every setting. It asks the
// same way everywhere: the question as the title, one line on what is lost
// (and what is NOT touched), Cancel, and the verb in the warning colour.
//
// The rule for WHEN to ask, so it stays consistent rather than sprinkled:
// ask before removing a saved/named thing or resetting a whole panel; do not
// ask when taking one item out of a list that is being edited in place (a
// bench champion, a swap rule, a filter chip) — those are edits, and putting
// the item back is one gesture.
//
// One provider hosts the dialog for the whole app; call sites just await
// `useConfirm()`. Enter confirms (the verb has focus, or the field of a
// `typeWord` question once the word is right), Escape cancels.
// ---------------------------------------------------------------------------

export type ConfirmSpec = {
  /** The question, as a title — "Delete 3 configs?" */
  title: string;
  /** What goes, and what stays. One or two sentences. */
  detail?: ReactNode;
  /** The verb on the committing button ("Delete", "Reset", "Clear"). */
  action: string;
  /** A THIRD answer, for a question whose real answer is neither yes nor no
   *  ("discard this team?" deserves "keep it instead").
   *  It reads as the safe way out, so it is neither coloured nor focused —
   *  and choosing it resolves the question as a refusal, because whatever it
   *  does instead is the caller's business, not this dialog's. */
  alt?: { label: string; onPick: () => void };
  /** Answers by itself after this long, the seconds left shown — for a
   *  question an unattended run cannot wait on forever. */
  timeoutMs?: number;
  /** What the timeout answers; NO unless this says yes. */
  timeoutAnswer?: boolean;
  /** The word the user must type before the verb works: for what one click
   *  too many would cost dearly. Capitals do not matter. */
  typeWord?: string;
};

export type ConfirmFn = (spec: ConfirmSpec) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/** The same dialog for code outside React (a battle run, a routine leg):
 *  set while the provider is mounted, null otherwise. */
export const confirmRef: { current: ConfirmFn | null } = { current: null };

/** Hosts the app's confirmation dialog. Mount once, at the root. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  // Questions WAIT their turn: one is shown, the rest queue behind it. A
  // question also comes from unattended code (`confirmRef` — a routine leg's
  // battle gate), so a new one must never answer the open one: the user's
  // "Delete team?" would vanish as a silent no, or the gate would fail a leg
  // nobody refused. A timed question's countdown starts once it is shown.
  type Pending = { spec: ConfirmSpec; resolve: (ok: boolean) => void };
  const [queue, setQueue] = useState<Pending[]>([]);
  const pending = queue[0] ?? null;
  const confirm = useCallback<ConfirmFn>(
    (spec) =>
      new Promise<boolean>((resolve) => {
        setQueue((prev) => [...prev, { spec, resolve }]);
      }),
    [],
  );
  /** Answers the shown question (only if it is still `which`) and shows the next. */
  const settleOne = useCallback((which: Pending | null, ok: boolean) => {
    setQueue((prev) => {
      if (!prev.length || (which && prev[0] !== which)) return prev;
      prev[0].resolve(ok);
      return prev.slice(1);
    });
  }, []);
  const settle = (ok: boolean) => settleOne(pending, ok);
  useEffect(() => {
    confirmRef.current = confirm;
    return () => {
      confirmRef.current = null;
    };
  }, [confirm]);
  // What was typed, and for which question: the next one starts empty.
  const [typed, setTyped] = useState<{ of: Pending; text: string } | null>(null);
  const text = typed?.of === pending ? (typed?.text ?? "") : "";
  const word = pending?.spec.typeWord;
  const locked = word != null && text.trim().toLowerCase() !== word.toLowerCase();
  // A question with a time limit counts down, and says no at zero.
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const ms = pending?.spec.timeoutMs;
    if (!pending || ms == null) return;
    const until = Date.now() + ms;
    const tick = () => {
      const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) settleOne(pending, pending.spec.timeoutAnswer === true);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [pending, settleOne]);
  const t = useT();
  return (
    <ConfirmContext value={confirm}>
      {children}
      {pending && (
        <AppDialog
          open
          onClose={() => settle(false)}
          title={pending.spec.title}
          secondaryActions={
            pending.spec.alt && (
              <Button
                onClick={() => {
                  const pick = pending.spec.alt?.onPick;
                  // Settle FIRST: the alternative usually opens a dialog of
                  // its own, and two modals must not overlap.
                  settle(false);
                  pick?.();
                }}
              >
                {pending.spec.alt.label}
              </Button>
            )
          }
          /* The verb takes focus so Enter commits — a confirmation that costs
             a mouse trip every time teaches people to stop reading it. It is
             the filled red one, so a glance says which of the two it is. */
          action={{
            label: pending.spec.action,
            onClick: () => settle(true),
            destructive: true,
            autoFocus: word == null,
            disabled: locked,
            disabledReason: word == null ? undefined : t("confirm.typeWord", { word }),
          }}
        >
          <Stack spacing={CONTROLS.gap.section}>
            {pending.spec.detail != null && (
              <Typography variant="body">{hoverMarks(pending.spec.detail)}</Typography>
            )}
            {word != null && (
              <TextField
                autoFocus
                label={t("confirm.typeWord", { word })}
                value={text}
                onChange={(e) => setTyped({ of: pending, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !locked) settle(true);
                }}
              />
            )}
            {pending.spec.timeoutMs != null && (
              <Typography variant="hint">
                {hoverMarks(
                  pending.spec.timeoutAnswer
                    ? t("confirm.timeLeftYes", {
                        span: spanLabel(t, left * 1000),
                        action: pending.spec.action,
                      })
                    : t("confirm.timeLeft", {
                        span: spanLabel(t, left * 1000),
                        cancel: t("common.cancel"),
                      }),
                )}
              </Typography>
            )}
          </Stack>
        </AppDialog>
      )}
    </ConfirmContext>
  );
}

/** Ask before a destructive gesture: `if (await confirm({...})) doIt()`.
 *  Resolves false on Cancel, Escape, or a click outside. */
export function useConfirm(): ConfirmFn {
  const fn = use(ConfirmContext);
  if (!fn) throw new Error("useConfirm needs a ConfirmProvider above it");
  return fn;
}

/** A key or right-click that landed in a text field is the field's: it keeps
 *  its own undo, its own keys and the native edit menu. */
export function inTextField(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest("input, textarea, [contenteditable='true']") != null
  );
}

/** The topmost open overlay (dialog, menu, popover), if any. */
export function topOverlay(): Element | undefined {
  const overlays = document.querySelectorAll(".MuiModal-root:not(.MuiModal-hidden)");
  return overlays[overlays.length - 1];
}

// F2 renames WHAT IS SELECTED, and nothing else: the
// focused element, or the nearest one around it that has a rename. A field
// being typed in keeps the key, and while an overlay (dialog, menu, popover)
// is open only a rename inside it can answer — even a hover-opened menu that
// left the focus on the page. ONE listener, so every surface obeys the same
// rule; a surface declares its rename with `useRenameKey`.
const renames = new WeakMap<Element, () => void>();
let renameKeyUsers = 0;
function onRenameKey(e: KeyboardEvent) {
  if (e.key !== "F2" || e.defaultPrevented || e.repeat) return;
  const at = e.target instanceof Element ? e.target : null;
  if (!at || inTextField(at)) return;
  const overlay = topOverlay();
  if (overlay && !overlay.contains(at)) return;
  for (let el: Element | null = at; el; el = el.parentElement) {
    const rename = renames.get(el);
    if (rename) {
      e.preventDefault();
      rename();
      return;
    }
  }
}

/** F2 on `ref`'s element, or on anything focused inside it, calls `rename`;
 *  null means this thing has no rename right now. A pane whose content is not
 *  focusable itself wants `tabIndex={-1}`, so a click into it selects it. */
export function useRenameKey(ref: RefObject<Element | null>, rename: (() => void) | null) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !rename) return;
    renames.set(el, rename);
    if (renameKeyUsers++ === 0) window.addEventListener("keydown", onRenameKey);
    return () => {
      renames.delete(el);
      if (--renameKeyUsers === 0) window.removeEventListener("keydown", onRenameKey);
    };
  }, [ref, rename]);
}

/**
 * The body of a "these were held back — proceed anyway?" question: a lead
 * line, then one line per piece naming it and why it was held. An upgrade
 * run asks it (`upgradeRun.tsx`); a sell round asks with its own picker
 * (`sellKeptDialog.tsx`), because there the answer is a choice of pieces.
 * The line's wording lives once, in `confirm.heldPiece`.
 *
 * A piece is named in words — set, slot, rank and level (`pieceName`) —
 * never by its id (docs/ui-rules.md, "a name is words; an id is evidence").
 * The reason is a catalog key, translated here.
 */
export function heldPiecesDetail(
  t: TranslateFn,
  lead: string,
  pieces: readonly { piece: UiPiece; why: I18nKey }[],
): ReactNode {
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Typography variant="note">{lead}</Typography>
      <Stack>
        {pieces.map(({ piece, why }) => (
          <Typography key={piece.id} variant="hint">
            {t("confirm.heldPiece", { piece: pieceName(piece, t), why: t(why) })}
          </Typography>
        ))}
      </Stack>
    </Stack>
  );
}

/** The ONE factory-reset control: every editable panel carries one, so a
 *  surface with settings always offers the same way back to defaults (the
 *  optimizer tabs, the Settings screen). `label` names what is being reset,
 *  as it reads mid-sentence ("the Stats panel", "every setting"); the default
 *  is "this panel". It ASKS before resetting — a reset throws away tuned
 *  values, and every reset asks the same way (see `ConfirmProvider`). */
export function PanelReset({
  onReset,
  name,
  nameMid,
  panel,
  detail,
  compact,
  label,
  tip,
}: {
  onReset: () => void;
  /** Replaces the confirm's detail line, for a reset that costs more. */
  detail?: string;
  /** What is reset, SENTENCE-INITIAL ("The Stats panel", "Every setting"). */
  name?: string;
  /** The same thing mid-sentence. Two forms rather than one capitalised in
   *  code: which words a language capitalises where is the language's own
   *  rule, and `charAt(0).toUpperCase()` only ever encoded English's. */
  nameMid?: string;
  /** A panel's title: fills `name` and `nameMid` as "the {panel} panel". */
  panel?: string;
  /** The icon alone, its words the hover's (a phone's crowded strip). */
  compact?: boolean;
  /** The button's word, when it says more than "Reset". */
  label?: string;
  /** Replaces the hover, for a reset that names what it clears. */
  tip?: ReactNode;
}) {
  const t = useT();
  const confirm = useConfirm();
  const named = panel == null ? undefined : t("panelReset.namedPanel", { panel });
  const namedMid = panel == null ? undefined : t("panelReset.namedPanelMid", { panel });
  const subject = name ?? named ?? t("panelReset.thisPanel");
  const subjectMid = nameMid ?? name ?? namedMid ?? t("panelReset.thisPanelMid");
  const ask = async () => {
    if (
      await confirm({
        title: t("panelReset.title", { name: markName(subjectMid) }),
        detail: detail ?? t("panelReset.detail", { name: markName(subject) }),
        action: t("panelReset.action"),
      })
    )
      onReset();
  };
  return (
    <Tooltip title={tip ?? t("panelReset.tip", { name: markName(subjectMid) })}>
      {compact ? (
        <IconButton color="error" aria-label={label ?? t("panelReset.action")} onClick={ask}>
          <RestartAltRounded />
        </IconButton>
      ) : (
        <Button color="error" startIcon={<RestartAltRounded />} onClick={ask}>
          {label ?? t("panelReset.action")}
        </Button>
      )}
    </Tooltip>
  );
}

/** A press's glyph while the work it started runs: the glyph's own size,
 *  so the press keeps its size, in the press's own colour. */
export function PressSpinner() {
  return <CircularProgress size={CONTROLS.actionGlyph} color="inherit" />;
}

/**
 * A button that swaps its label while its action runs ("Start game" →
 * "Starting game…"). The two labels are different lengths, so the naive
 * version resizes the button — and every button beside it — on click.
 * Instead BOTH labels are stacked in one grid cell: the
 * inactive one stays laid out but invisible, so the button is always as wide
 * as its widest state and the row never shifts.
 */
export function BusyButton(props: {
  label: ReactNode;
  busyLabel: ReactNode;
  busy: boolean;
  disabled?: boolean;
  color?: "primary" | "error";
  onClick: () => void;
}) {
  const layer = (children: ReactNode, shown: boolean) => (
    <Box
      sx={{
        gridArea: "1 / 1",
        visibility: shown ? "visible" : "hidden",
        whiteSpace: "nowrap",
      }}
      aria-hidden={shown ? undefined : true}
    >
      {children}
    </Box>
  );
  return (
    <Button color={props.color} onClick={props.onClick} disabled={props.disabled}>
      <Box sx={{ display: "grid", placeItems: "center" }}>
        {layer(props.label, !props.busy)}
        {layer(props.busyLabel, props.busy)}
      </Box>
    </Button>
  );
}

/** A control row: center-aligned, wraps, toolbar gaps (CONTROLS.gap.toolbar). */
export function Toolbar(props: { children: ReactNode; sx?: object }) {
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        flexWrap: "wrap",
        gap: CONTROLS.gap.toolbar,
        ...props.sx,
      }}
    >
      {props.children}
    </Stack>
  );
}

/**
 * THE drop-to-delete bar (one pattern for taking a
 * thing away by dragging it — a champion out of a team, a team, a skill priority, a
 * condition, a rule). FIXED at the window's foot and drawn only while a
 * thing it can take is in flight, so it is in view however long the list
 * and wherever it is scrolled, and never stands where a legal drop would be.
 * Its board wraps its collision in `binFirst` (the bar beats what lies under
 * it) and its auto-scroll in `binAutoScroll`; the drop itself asks exactly
 * what the thing's menu Delete or Remove asks.
 */
export function DropBin({
  label,
  takes,
}: {
  label: string;
  /** Whether the thing now in flight (its id and drag data) is one the bar
   *  can TAKE — not merely one it would refuse on the drop (a bar shown for a locked team promised a delete it never
   *  did). Leave it showing nothing rather than offer a dead drop. */
  takes: (id: string, drag: Record<string, unknown> | undefined) => boolean;
}) {
  // The bar shows ITSELF, from the drag's own events: a host holding a
  // "dragging" flag re-rendered its whole page to draw it (seconds on a 300-champion team).
  const [shown, setShown] = useState(false);
  useDndMonitor({
    onDragStart: (e) => setShown(takes(String(e.active.id), e.active.data.current)),
    onDragEnd: () => setShown(false),
    onDragCancel: () => setShown(false),
  });
  return shown ? <BinBar label={label} /> : null;
}

/**
 * THE ghost of a dragged row in a sortable list (a
 * queue entry could not be pulled out of the run card). A row clamped to its
 * pane kept the pane from growing, but it also could not travel to the
 * drop-to-delete bar. dnd-kit's own answer is a `DragOverlay`: a ghost in a
 * layer of its own that follows the pointer anywhere, while the row itself
 * only slides to where it would land. It names the thing (`label` of the
 * active id) and says when the drop deletes.
 */
export function DragGhost({ label }: { label: (id: string) => string }) {
  const theme = useTheme();
  const t = useT();
  const { active } = useDndContext();
  return (
    <DragOverlay dropAnimation={null} zIndex={theme.zIndex.modal}>
      {active && (
        <Box sx={{ transform: `rotate(${CONTROLS.plans.ghost.tilt}deg)` }}>
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
            <StatusBadge label={label(String(active.id))} color="primary" />
            <BinBadge label={t("plan.drag.delete")} />
          </Stack>
        </Box>
      )}
    </DragOverlay>
  );
}

/** …and a badge for a drag's ghost that says the drop deletes — it reads
 *  the zone under the pointer itself, so only the badge re-renders. */
export function BinBadge({ label }: { label: string }) {
  const { over } = useDndContext();
  return isBin(over) ? <StatusBadge label={label} color="error" /> : null;
}

function BinBar({ label }: { label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: "bin", data: BIN_DROP });
  useLivePointer();
  return (
    <Box
      ref={(el: HTMLElement | null) => {
        setNodeRef(el);
        bindBinNode(el);
      }}
      data-testid="drop-bin"
      data-over={isOver ? "true" : undefined}
      sx={{
        position: "fixed",
        left: "50%",
        bottom: (th) => th.spacing(CONTROLS.gap.section),
        transform: "translateX(-50%)",
        zIndex: "appBar",
        minWidth: CONTROLS.plans.slot.w * 3,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: CONTROLS.gap.toolbar,
        p: CONTROLS.pad.roomy,
        boxSizing: "border-box",
        borderRadius: CONTROLS.badgeRadius,
        borderWidth: CONTROLS.plans.insert,
        borderStyle: isOver ? "solid" : "dashed",
        borderColor: "error.main",
        color: "error.main",
        bgcolor: "background.paper",
        boxShadow: isOver ? 8 : 4,
      }}
    >
      <BinIcon />
      <Typography variant="label">{label}</Typography>
    </Box>
  );
}

/** THE bin glyph — red on every screen (`BIN_ICON_CLASS`); `sweep` is
 *  the clear-everything one. Raw MUI delete icons are banned by ESLint. */
export function BinIcon({ sweep, className, ...props }: SvgIconProps & { sweep?: boolean }) {
  const Icon = sweep ? DeleteSweepRounded : DeleteOutlineRounded;
  return (
    <Icon {...props} className={className ? `${BIN_ICON_CLASS} ${className}` : BIN_ICON_CLASS} />
  );
}

/** A card head's "clear all of it" glyph: it asks (`useConfirm`), then
 *  clears. Dimmed in place while there is nothing to clear (`empty` says
 *  why) or the team is locked (`EditLock`, whose reason it shows). */
export function ClearAllButton(props: {
  label: string;
  /** Why there is nothing to clear; set, the glyph is dimmed. */
  empty?: string;
  confirmTitle: string;
  confirmDetail: string;
  onClear: () => void;
}) {
  const t = useT();
  const lock = useEditLock();
  const confirm = useConfirm();
  const ask = async () => {
    const yes = await confirm({
      title: props.confirmTitle,
      detail: props.confirmDetail,
      action: t("common.clear"),
    });
    if (yes) props.onClear();
  };
  return (
    <IconLabel label={props.label} detail={lock ?? props.empty}>
      <IconButton
        aria-label={plainName(props.label)}
        color="error"
        disabled={props.empty != null || lock != null}
        onClick={() => void ask()}
      >
        <BinIcon sweep sx={{ fontSize: CONTROLS.actionGlyph }} />
      </IconButton>
    </IconLabel>
  );
}

/**
 * The icon-only toggle — the slot and set pickers inside a filter flyout.
 * It is the app's ordinary toggle with ONE change:
 * as tall as it is wide. An icon has no text to justify the horizontal
 * padding, and a wall of sprites reads as a grid only when the cells don't
 * stretch sideways. The CORNER, the border, the selected treatment are all
 * the app's own — this is not a square-cornered control.
 *
 * The geometry lives in `theme.ts` (`TILE_TOGGLE_CLASS`); this only names
 * the control.
 */
export function TileToggle(props: {
  value: string | number;
  selected: boolean;
  /** Receives the click, so a host can read Ctrl/⌘ for "all of them". */
  onChange: (e: React.MouseEvent) => void;
  /** Out of reach under the other filters — kept in place, greyed. */
  disabled?: boolean;
  /** A tile that ALSO has a menu (the pinned saved filters, whose menu is
   *  the Filter button's). */
  menu?: { title: string; open: (at: MenuAt) => void };
  /** Its name, for a tile whose glyph is the only thing on it. */
  "aria-label"?: string;
  /** It holds lines of words, not a glyph: as big as they are. */
  words?: boolean;
  children: ReactNode;
}) {
  return (
    <ToggleButton
      className={props.words ? `${TILE_TOGGLE_CLASS} ${WORD_TILE_CLASS}` : TILE_TOGGLE_CLASS}
      aria-label={props["aria-label"]}
      value={props.value}
      selected={props.selected}
      disabled={props.disabled}
      onChange={props.onChange}
      {...(props.menu ? rowMenuProps(props.menu.title, props.menu.open) : {})}
    >
      {props.children}
    </ToggleButton>
  );
}

// ---- the control grammar ----------------------------
// Ask what a control ANSWERS, then draw that, everywhere in the app:
//  - "which part am I looking at?"  → `ViewTabs` (an underline, no box);
//  - "which one of these values?"   → `ValueRow` (a caption, then segments);
//  - "does this change what the app does from now on?" → a `SettingSwitch`
//    (a switch with its words);
//  - "does this only change what I see?" → a `FlagTile` (no frame, lit
//    while on);
//  - "which of these items?"        → checkboxes;
//  - "which of these to show?"      → the `FilterBar`.
// A BUTTON is one of two looks: GO (`variant="primary"`, filled) starts
// something that keeps running, its Stop `destructive` in the same slot;
// DO (the default outline, square when it is a glyph) happens once.

/** A setting's picture(s) before its name: decoration, the name says it. */
function LabelIcon(props: { icon?: ReactNode }) {
  if (props.icon == null) return null;
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        mr: CONTROLS.gap.wrap,
        flexShrink: 0,
      }}
    >
      {props.icon}
    </Box>
  );
}

/**
 * THE SETTING: a switch with its words — "from now on, the app does this".
 * Words always: a setting changes what happens when no one is looking, so
 * its state must read without a hover. `detail` is a quiet second line
 * (what it costs); `hover` explains where the line cannot, behind an ⓘ
 * beside the label like every other setting's (a
 * plate on the whole row was found by chance only).
 */
export function SettingSwitch(props: {
  label: string;
  /** The label with a picture in place of a word; it speaks `label`. */
  drawn?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
  detail?: ReactNode;
  hover?: ReactNode;
  disabled?: boolean;
  /** A setting that failed to apply (Mirror's lost connection). */
  error?: boolean;
  /** The game's picture(s) of what the setting is about, before its name. */
  icon?: ReactNode;
}) {
  return (
    <Stack
      component="label"
      direction="row"
      sx={{
        alignItems: props.detail ? "flex-start" : "center",
        gap: CONTROLS.gap.wrap,
        minWidth: 0,
        cursor: props.disabled ? "default" : "pointer",
      }}
    >
      <Switch
        checked={props.on}
        disabled={props.disabled}
        color={props.error ? "error" : "primary"}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <Stack sx={{ minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: "center", minWidth: 0 }}>
          <LabelIcon icon={props.icon} />
          <MeasuredHover label={props.label}>
            {(ref) => (
              <Typography
                ref={ref}
                variant="label"
                noWrap
                sx={props.error ? { color: "error.main" } : undefined}
              >
                {props.drawn ?? props.label}
              </Typography>
            )}
          </MeasuredHover>
          {/* Inside the label, so a click on the ⓘ must not flip the switch. */}
          {props.hover && (
            <Box component="span" sx={{ display: "flex" }} onClick={(e) => e.preventDefault()}>
              <InfoTip tip={props.hover} />
            </Box>
          )}
        </Stack>
        {props.detail && <Typography variant="hint">{hoverMarks(props.detail)}</Typography>}
      </Stack>
    </Stack>
  );
}

/** A page's tab rows, pinned in its scroll area. A sticky box stops
 *  at its scroller's padding edge, so the band reaches up into the page's
 *  padding and paints it: nothing shows through the strip above it. Over
 *  the cards' own pinned heads, which scroll under it. */
export const TAB_BAND = {
  position: "sticky",
  // The page's top padding, as the shell set it (`--rm-page-top`, a
  // phone's is tighter): the band reaches up over exactly that.
  top: (t: Theme) => `calc(-1 * var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)}))`,
  // Doubled: a parent `Stack` zeroes its children's margins, which left the
  // band resting a padding lower than where it pins — the strip jumped up
  // as the page began to scroll.
  "&&": { mt: (t: Theme) => `calc(-1 * var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)}))` },
  pt: (t: Theme) => `var(--rm-page-top, ${t.spacing(CONTROLS.pad.page)})`,
  zIndex: (t: Theme) => t.zIndex.appBar,
  bgcolor: "background.default",
} as const;

/**
 * THE PAGE'S HEAD BAND: its tab strips, the toolbar that acts on what they
 * show and, on a phone, the subject picker above them — pinned at the top
 * of the page's scroll area (`TAB_BAND`), never scrolled away
 * (`docs/ui-rules.md`, "One vertical scrollbar in a stack"). It tells the
 * page how tall it stands (`--rm-band-h`), so a card's pinned head and a
 * table's header row stick under it (`STICKY_TOP`). One per page.
 */
export function HeadBand(props: {
  children: ReactNode;
  sx?: SxProps<Theme>;
  /** No band: the page does not scroll in this layout (a desktop pane
   *  layout); the children stand as they are. */
  off?: boolean;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const host = el?.closest<HTMLElement>("[data-page-body]");
    if (!el || !host) return;
    // Where the pinned band ends: its pin (above the padding's edge when it
    // reaches up over the page's top padding) plus its height.
    const write = () =>
      host.style.setProperty(
        "--rm-band-h",
        `${el.offsetHeight + (parseFloat(getComputedStyle(el).top) || 0)}px`,
      );
    write();
    const ro = new ResizeObserver(write);
    ro.observe(el);
    return () => {
      ro.disconnect();
      host.style.removeProperty("--rm-band-h");
    };
  }, [el]);
  if (props.off) return <>{props.children}</>;
  return (
    <Box
      ref={setEl}
      data-head-band=""
      sx={[
        TAB_BAND,
        { [TABS_POSITION]: "static" },
        ...(Array.isArray(props.sx) ? props.sx : [props.sx]),
      ]}
    >
      {props.children}
    </Box>
  );
}

/** A tab strip's own pin: sticky where it stands, static inside the head
 *  band, which pins it already. */
const TABS_POSITION = "--rm-tabs-pos";

/**
 * THE VIEW SWITCH: which part of a screen stands below it. Text on an
 * underline, never a box, on the edge of the panel it swaps — so it never
 * reads as a setting. `sub` is the second level (Skill priorities · Battle goal under Battle
 * plan). `trailing` stands at the strip's right end. A `dead` tab stays in
 * its place, dimmed, and says why in its hover — never a hole in the strip.
 * Wider than its row, the strip stays ONE line — `trailing` included — and
 * the tabs scroll by arrows that show only while they really overflow
 * (`useTabsOverflow`). It is the app's
 * only tab strip: `check:ui` fails a raw MUI `Tabs`/`Tab` anywhere else. A
 * value is a string or a number (a manual's tabs are its indexes).
 */
export function ViewTabs<T extends string | number>(props: {
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  tabs: { value: T; label: ReactNode; icon?: ReactElement; mark?: ReactNode; dead?: string }[];
  sub?: boolean;
  trailing?: ReactNode;
}) {
  const height = props.sub ? CONTROLS.buttonHeight : CONTROLS.tabHeight;
  return <FitTabs {...props} height={height} />;
}

/** The strip's own value for its "More" tab. */
const MORE_TAB = "\u0000more";

/**
 * Which tabs and trailing verbs fit the strip.
 * The trailing verbs wrap below first; tabs that still do not fit go behind
 * a "More" TAB at the strip's end — the strip never scrolls. Every tab keeps
 * its place: the one picked from "More" is named on that tab, underlined.
 */
function useTabsFit<T extends string | number>(
  tabs: { value: T }[],
  hasTrailing: boolean,
  value: T,
) {
  const [rowRef, rowW] = useBoxWidth();
  const [rowEl, setRowEl] = useState<HTMLElement | null>(null);
  const [trailEl, setTrailEl] = useState<HTMLDivElement | null>(null);
  // Each tab's width as last seen on screen: a tab in "More" keeps its last.
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [trailW, setTrailW] = useState(0);
  const labels = tabs.map((tab) => String(tab.value)).join("|");
  useLayoutEffect(() => {
    if (!rowEl) return;
    const read = () => {
      setWidths((was) => {
        const next = new Map(was);
        for (const el of rowEl.querySelectorAll<HTMLElement>("[data-tabkey]"))
          next.set(el.dataset.tabkey!, Math.ceil(el.getBoundingClientRect().width));
        return [...next].every(([k, v]) => was.get(k) === v) ? was : next;
      });
      setTrailW(Math.ceil(trailEl?.getBoundingClientRect().width ?? 0));
    };
    read();
    const ro = new ResizeObserver(read);
    for (const el of rowEl.querySelectorAll("[data-tabkey]")) ro.observe(el);
    if (trailEl) ro.observe(trailEl);
    return () => ro.disconnect();
    // `value`: a pick from "More" puts a tab on the strip whose width was
    // only guessed; it is read once it stands there.
  }, [rowEl, trailEl, labels, rowW, value]);
  const setRow = (el: HTMLElement | null) => {
    setRowEl(el);
    rowRef(el);
  };
  const w = (key: string) => widths.get(key) ?? CONTROLS.layout.tabGuessW;
  const total = tabs.reduce((sum, tab) => sum + w(String(tab.value)), 0);
  // A trailing glyph or two keeps its place on the row: a tab goes into
  // "More" first, never the glyph onto a line of its own.
  // So does a wider group while the picked tab and the overflow glyph still
  // fit beside it: a line of its own costs a phone more than a tab in "⋯".
  const pickedW = w(String(value));
  const small =
    hasTrailing &&
    trailW > 0 &&
    (trailW <= CONTROLS.layout.tabGuessW ||
      trailW + pickedW + w(MORE_TAB) + 3 * CONTROLS.layout.stripGap <= rowW);
  const room = rowW - CONTROLS.layout.stripGap - (small ? trailW + CONTROLS.layout.stripGap : 0);
  const oneRow =
    !rowW || small || total + (hasTrailing ? trailW + 2 * CONTROLS.layout.stripGap : 0) <= rowW;
  let shown = tabs;
  if (rowW && total > room) {
    // The picked tab is ALWAYS on the strip, a tab like the others: its
    // room is kept first, and the tabs before it fill what is left.
    const picked = tabs.find((tab) => tab.value === value);
    shown = picked ? [picked] : [];
    let used = w(MORE_TAB) + (picked ? w(String(picked.value)) : 0);
    for (const tab of tabs) {
      if (tab === picked) continue;
      if (used + w(String(tab.value)) > room) break;
      shown.push(tab);
      used += w(String(tab.value));
    }
  }
  return { setRow, setTrail: setTrailEl, oneRow, shown: new Set(shown.map((tab) => tab.value)) };
}

function FitTabs<T extends string | number>(props: {
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  tabs: { value: T; label: ReactNode; icon?: ReactElement; mark?: ReactNode; dead?: string }[];
  sub?: boolean;
  trailing?: ReactNode;
  height: number;
}) {
  const t = useT();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const { height } = props;
  const { setRow, setTrail, oneRow, shown } = useTabsFit(
    props.tabs,
    props.trailing != null,
    props.value,
  );
  const hidden = props.tabs.filter((tab) => !shown.has(tab.value));
  const tabSx = {
    minHeight: height,
    height,
    gap: CONTROLS.gap.wrap,
    // Every tab as wide as its words, one padding for all: a short label
    // padded out to MUI's minimum made the gaps uneven.
    minWidth: 0,
    px: CONTROLS.layout.tabPadX,
    [`html[${TOUCH_ATTR}] &`]: { px: CONTROLS.layout.tabPadXTouch },
    ...(props.sub && { typography: "label" }),
  } as const;
  const trailing = props.trailing != null && (
    <Box
      ref={setTrail}
      sx={{ display: "inline-flex", pb: CONTROLS.gap.wrap, flexShrink: 0, maxWidth: "100%" }}
    >
      {props.trailing}
    </Box>
  );
  return (
    <Box
      sx={{
        // EVERY TAB STRIP STAYS (`docs/ui-rules.md`): pinned under the page's
        // band and the card heads around it, on its holder's ground.
        position: `var(${TABS_POSITION}, sticky)`,
        top: STICKY_TOP,
        zIndex: 2,
        bgcolor: STICKY_GROUND,
      }}
    >
      <Stack
        ref={setRow}
        direction="row"
        sx={{
          alignItems: "flex-end",
          gap: CONTROLS.gap.toolbar,
          borderBottom: CONTROLS.hairline,
          borderColor: "divider",
        }}
      >
        <Tabs
          value={props.value}
          onChange={(_, v: T | typeof MORE_TAB) => {
            if (v === MORE_TAB) return;
            if (!props.tabs.find((tab) => tab.value === v)?.dead) props.onChange(v);
          }}
          aria-label={props.ariaLabel}
          sx={{ minHeight: height, height, flex: "0 1 auto", minWidth: 0 }}
        >
          {props.tabs
            .filter((tab) => shown.has(tab.value))
            .map((tab) => (
              <Tab
                key={tab.value}
                value={tab.value}
                data-tabkey={String(tab.value)}
                icon={tab.icon}
                iconPosition="start"
                aria-disabled={tab.dead ? true : undefined}
                disableRipple={tab.dead != null}
                label={
                  <Explainer wrap tip={tab.dead}>
                    {tab.mark == null ? (
                      tab.label
                    ) : (
                      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
                        {tab.label}
                        {tab.mark}
                      </Stack>
                    )}
                  </Explainer>
                }
                sx={{
                  ...tabSx,
                  ...(tab.dead && { color: "text.disabled", cursor: "default" }),
                }}
              />
            ))}
          {/* The tabs that do not fit stand behind ONE glyph at the strip's
              end — never a word: the bottom bar's "More" is the pages'. It
              is never the picked tab (that one is always on the strip). */}
          {hidden.length > 0 && (
            <Tab
              value={MORE_TAB}
              data-tabkey={MORE_TAB}
              data-more-tab=""
              aria-haspopup="menu"
              aria-label={t("common.moreTabs")}
              onClick={(e) => setMenu(e.currentTarget)}
              label={<MoreHorizRounded fontSize="small" />}
              sx={tabSx}
            />
          )}
        </Tabs>
        {oneRow && trailing && <Box sx={{ flex: 1 }} />}
        {oneRow && trailing}
      </Stack>
      {!oneRow && trailing && (
        // A line of their own starts at the content edge, as every row does.
        <Stack direction="row" sx={{ flexWrap: "wrap", pt: CONTROLS.gap.wrap }}>
          {trailing}
        </Stack>
      )}
      <Menu anchorEl={menu} open={menu != null} onClose={() => setMenu(null)}>
        {hidden.map((tab) => (
          <MenuItem
            key={tab.value}
            selected={tab.value === props.value}
            disabled={tab.dead != null}
            onClick={() => {
              setMenu(null);
              props.onChange(tab.value);
            }}
            sx={{ gap: CONTROLS.gap.wrap }}
          >
            {tab.icon}
            {tab.label}
            {tab.mark}
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}

/** One value of a `ValueRow`. A dead one says why in its hover. */
export type ValueOption<T extends string> = {
  value: T;
  label: ReactNode;
  /** Draw the segment as this glyph: `label` becomes its hover's name
   *  and `hover` the line under it — for a row too narrow for the words. */
  icon?: ReactNode;
  disabled?: boolean;
  hover?: ReactNode;
};

/**
 * THE VALUE PICKER: one of a few values of a setting, as a row of segments
 * with its caption IN FRONT — always, so it never reads as a view switch.
 * Up to five short words; more, or longer, is a chip that opens a pick list.
 * `value` null presses none. `onRepress` hears a press on the value already
 * pressed (the preview's way back from a board it was handed).
 */
export function ValueRow<T extends string>(props: {
  label: string;
  value: T | null;
  /** `e`: the press, for a value that opens something under it. */
  onChange: (v: T, e: React.MouseEvent<HTMLElement>) => void;
  options: ValueOption<T>[];
  /** The caption is said by what holds the row (the Run card's own title):
   *  it still names the group for a screen reader. */
  bare?: boolean;
  onRepress?: (e: React.MouseEvent<HTMLElement>) => void;
  /** The choices one above the other — long words on a phone
   *  stay one joined control instead of wrapping apart. */
  vertical?: boolean;
  /** Every choice dead. */
  disabled?: boolean;
  /** Not in use now, yet it takes a pick: the words read muted. */
  muted?: boolean;
  /** Never wraps inside: a wrapped row grew its line. */
  nowrap?: boolean;
}) {
  const lock = useEditLock();
  return (
    <Stack
      direction="row"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
    >
      {!props.bare && <TruncatedText variant="label" text={props.label} />}
      <ToggleButtonGroup
        orientation={props.vertical ? "vertical" : undefined}
        className={props.nowrap ? NOWRAP_TOGGLE_CLASS : undefined}
        // One width for every choice: a column of ragged buttons reads as
        // several controls.
        sx={{
          ...(props.vertical && {
            "& > *": { display: "flex" },
            "& .MuiToggleButton-root": { flex: 1 },
          }),
          ...(props.muted && { "& .MuiToggleButton-root": { color: "text.disabled" } }),
        }}
        exclusive
        aria-label={plainName(props.label)}
        value={props.value}
        onChange={(e, v: T | null) => {
          const press = e as React.MouseEvent<HTMLElement>;
          if (v != null) props.onChange(v, press);
          else props.onRepress?.(press);
        }}
      >
        {props.options.map((o) => {
          const button = (
            <ToggleButton
              value={o.value}
              // An icon segment is a tile: an icon has no line box, and the
              // button would collapse onto its padding.
              className={o.icon != null ? TILE_TOGGLE_CLASS : undefined}
              disabled={o.disabled || props.disabled || lock != null}
              aria-label={o.icon != null && typeof o.label === "string" ? o.label : undefined}
            >
              {o.icon ?? o.label}
            </ToggleButton>
          );
          return o.icon != null ? (
            <IconLabel key={o.value} label={o.label} detail={lock ?? o.hover}>
              {button}
            </IconLabel>
          ) : (
            <Explainer key={o.value} wrap tip={lock ?? o.hover}>
              {button}
            </Explainer>
          );
        })}
      </ToggleButtonGroup>
    </Stack>
  );
}

/**
 * THE VIEW FLAG: "show this or not" as a glyph. No frame — it never acts —
 * and lit on a soft plate while on, so it can't be taken for a button or for
 * a picked value. Its hover says the state and the click. `bind` takes a
 * control menu's props (`rowMenuProps`) where its right-click has one. A
 * flag that changes what the app DOES is a `SettingSwitch`, never this.
 */
export function FlagTile(props: {
  label: string;
  detail?: ReactNode;
  on: boolean;
  onClick: (e: React.MouseEvent) => void;
  bind?: object;
  children: ReactNode;
}) {
  return (
    <IconLabel label={props.label} detail={props.detail}>
      <ToggleButton
        className={`${TILE_TOGGLE_CLASS} ${FLAG_TILE_CLASS}`}
        aria-label={plainName(props.label)}
        value="on"
        selected={props.on}
        onChange={props.onClick}
        {...props.bind}
      >
        {props.children}
      </ToggleButton>
    </IconLabel>
  );
}

/**
 * A press that is WAITING to start again on its own:
 * "play ahead after each turn" between two turns played ahead. Not red — nothing runs
 * — but lit like a toggle that is on, and breathing, so a slot the user
 * armed never reads as idle. It turns back into the red Stop the moment the
 * work starts again; a click here ends the wait. Every such press wears
 * this one look.
 */
export function ArmedTile(props: {
  label: string;
  detail?: ReactNode;
  onClick: (e: React.MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <IconLabel label={props.label} detail={props.detail}>
      <ToggleButton
        className={TILE_TOGGLE_CLASS}
        aria-label={plainName(props.label)}
        value="on"
        selected
        onChange={props.onClick}
        sx={{
          ...BREATHE_KEYFRAMES,
          animation: BREATHE_ANIMATION,
          [REDUCED_MOTION]: { animation: "none" },
        }}
      >
        {props.children}
      </ToggleButton>
    </IconLabel>
  );
}

/** A box of a sortable list, picked up ANYWHERE on it by the pointer
 *  (`usePointerSortable`): it rides with the drag and stays behind as a
 *  ghost while its neighbours slide. It carries only the pointer listeners
 *  — not dnd-kit's `attributes`, whose role="button" would swallow the
 *  presses of the controls inside it. A press stays a press: the drag
 *  starts only after the pointer travels. `row` lays its children out in a
 *  line (a key and its arrow). `grip` names a handle drawn in front: then
 *  only the handle picks the box up, and the box's own fields (a number
 *  being selected, a select) never start a drag. */
export function SortableBox(props: {
  id: string;
  row?: boolean;
  grip?: string;
  children: ReactNode;
}) {
  if (props.grip != null) return <GripSortableBox {...props} grip={props.grip} />;
  return <AnywhereSortableBox {...props} />;
}

function AnywhereSortableBox(props: { id: string; row?: boolean; children: ReactNode }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = usePointerSortable({
    id: props.id,
  });
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      className={DRAG_HANDLE_CLASS}
      sx={{
        ...(props.row && { display: "flex", alignItems: "center", gap: CONTROLS.gap.wrap }),
        cursor: "grab",
        touchAction: "none",
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      {props.children}
    </Box>
  );
}

function GripSortableBox(props: { id: string; grip: string; children: ReactNode }) {
  const lock = useEditLock();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.id, disabled: lock != null });
  return (
    <Box
      ref={setNodeRef}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? CONTROLS.plans.ghost.left : 1,
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      <IconLabel label={props.grip}>
        <Box
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          className={DRAG_HANDLE_CLASS}
          aria-label={props.grip}
          sx={{
            display: "inline-flex",
            flex: "none",
            color: "text.disabled",
            cursor: isDragging ? "grabbing" : "grab",
            touchAction: "none",
          }}
        >
          <DragIndicatorRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </Box>
      </IconLabel>
      <Box sx={{ flex: 1, minWidth: 0 }}>{props.children}</Box>
    </Box>
  );
}

/** One key of a `KeyOrder`, its arrow riding with it. */
export function SortableKey({ id, children }: { id: string; children: ReactNode }) {
  return (
    <SortableBox id={id} row>
      {children}
    </SortableBox>
  );
}

/** KEYS DRAGGED INTO A NEW ORDER — `KeyOrder`'s drag for a host that draws
 *  its own keys, each wrapped in a `SortableKey` under these `ids`. A press
 *  stays a press: the drag starts only once the pointer travels. */
export function SortableKeys(props: {
  ids: readonly string[];
  onMove: (from: number, to: number) => void;
  /** Let go on the drop-to-remove bar (`DropBin`,
   *  as a member dragged off the Members card): the key at that index goes. */
  remove?: { label: string; at: (index: number) => void };
  children: ReactNode;
}) {
  const sensors = useBoardDnd();
  const locked = useEditLock() != null;
  const ids = [...props.ids];
  const remove = props.remove;
  return (
    <DndContext
      sensors={lockedSensors(sensors, locked)}
      collisionDetection={KEY_COLLISION}
      autoScroll={binAutoScroll()}
      onDragEnd={(e) => {
        const from = ids.indexOf(String(e.active.id));
        if (remove && from >= 0 && e.over?.data.current?.zone === BIN_DROP.zone) {
          remove.at(from);
          return;
        }
        const to = e.over ? ids.indexOf(String(e.over.id)) : -1;
        if (from >= 0 && to >= 0 && from !== to) props.onMove(from, to);
      }}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        {props.children}
      </SortableContext>
      {remove && <DropBin label={remove.label} takes={(id) => !locked && ids.includes(id)} />}
    </DndContext>
  );
}

/** A key NOT in use, picked up to join the order where it is dropped
 *  — a press still adds it at the end. */
function SpareKey({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({ id, disabled });
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      className={disabled ? undefined : DRAG_HANDLE_CLASS}
      sx={{
        display: "flex",
        cursor: disabled ? undefined : "grab",
        touchAction: "none",
        transform: CSS.Translate.toString(transform),
        zIndex: isDragging ? 1 : undefined,
      }}
    >
      {children}
    </Box>
  );
}

/** A key in use moves to the nearest place — among the KEYS: the row's own
 *  centre would otherwise win past the last key, and the end was out of
 *  reach. A spare key lands only where the pointer is — let go back in its
 *  own row, it stays out. */
const keyOrderCollision: CollisionDetection = (args) =>
  String(args.active.id).startsWith("spare:")
    ? pointerWithin(args)
    : closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter((c) => c.id !== ORDER_END),
      });

/** The keys' own rule, behind the drop-to-remove bar, which wins under the
 *  pointer and nowhere else (`binFirst`). */
const KEY_COLLISION = binFirst(keyOrderCollision);

/** The order's own row, which a spare key dropped past its last key joins
 *  at the end. */
const ORDER_END = "keyorder:end";
function OrderRow({ sx, children }: { sx: object; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: ORDER_END });
  return (
    <Stack ref={setNodeRef} direction="row" spacing={CONTROLS.gap.wrap} sx={sx}>
      {children}
    </Stack>
  );
}

/**
 * AN ORDER OF KEYS (the optimizer's tie breakers, the Grim Forest's trait
 * cards — one control, one look): the keys in use as a
 * breadcrumb, first first — drag one to move it, press one to take it out —
 * and the keys not in use greyed below, a press adding it at the end and a
 * drag putting it where it is dropped. A key
 * that cannot do its work here stays removable but reads disabled, its
 * reason in the hover (`blockedTipOf`).
 */
export function KeyOrder<K extends string | number>(props: {
  value: readonly K[];
  /** Every key, in the order the greyed row offers them. */
  options: readonly K[];
  label: (key: K) => ReactNode;
  color?: (key: K) => string | undefined;
  blockedTipOf?: (key: K) => ReactNode;
  /** What an empty order says. */
  empty: ReactNode;
  /** The hover of a blocked key that is in use: how to take it out. */
  removeTip?: (reason: ReactNode) => ReactNode;
  /** Every key stays in the order: a press takes none out (the trait cards). */
  fixed?: boolean;
  /** Beside a key in use, after its button — a pick line's count. */
  extra?: (key: K) => ReactNode;
  /** No grey row, and none of its room, once every option is in use — a
   *  list whose options ARE its keys (a role's champions). */
  hideSpent?: boolean;
  /** Keys drawn WITHOUT the toggle's frame — a key that is its own picture
   *  (a champion's face). Still pressed to take out;
   *  a key out of use is the same picture, dimmed. */
  bare?: boolean;
  /** A key in use let go on the drop-to-remove bar leaves the order — the
   *  bar's words. Not on a `fixed` order. */
  binLabel?: string;
  onChange: (next: K[]) => void;
}) {
  const { value, onChange } = props;
  const blockedOf = (k: K) => props.blockedTipOf?.(k) ?? null;
  const row = { alignItems: "center", flexWrap: "wrap", minHeight: CONTROLS.tieBreakRow };
  // dnd-kit, not HTML5 `draggable`: the window's own file drop
  // (`onDragDropEvent`, src/dropZone.tsx) swallows HTML5 drags on Windows,
  // so the native one never moved a key. A LOCKED order cannot be picked up.
  const sensors = useBoardDnd();
  const locked = useEditLock() != null;
  const ids = value.map(String);
  const binned = props.binLabel != null && !props.fixed;
  const onDragEnd = (e: DragEndEvent) => {
    if (binned && e.over?.data.current?.zone === BIN_DROP.zone) {
      const at = ids.indexOf(String(e.active.id));
      if (at >= 0) onChange(value.filter((_, i) => i !== at));
      return;
    }
    const to = e.over ? ids.indexOf(String(e.over.id)) : -1;
    const spare = props.options.find((k) => `spare:${k}` === String(e.active.id));
    if (spare != null) {
      // A spare key dropped on a key stands before it; on the row, last.
      if (to >= 0) onChange([...value.slice(0, to), spare, ...value.slice(to)]);
      else if (e.over?.id === ORDER_END) onChange([...value, spare]);
      return;
    }
    const from = ids.indexOf(String(e.active.id));
    if (from >= 0 && to >= 0 && from !== to) onChange(arrayMove([...value], from, to));
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <DndContext
        sensors={lockedSensors(sensors, locked)}
        collisionDetection={KEY_COLLISION}
        autoScroll={binAutoScroll()}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <OrderRow sx={row}>
            {value.map((key, i) => {
              const why = blockedOf(key);
              const press = () => !props.fixed && onChange(value.filter((k) => k !== key));
              const button = props.bare ? (
                <ButtonBase onClick={press} sx={{ borderRadius: CONTROLS.badgeRadius }}>
                  {props.label(key)}
                </ButtonBase>
              ) : (
                <ToggleButton
                  value={String(key)}
                  selected
                  onChange={press}
                  sx={{ color: why != null ? "text.disabled" : props.color?.(key) }}
                >
                  {props.label(key)}
                </ToggleButton>
              );
              return (
                <SortableKey key={String(key)} id={String(key)}>
                  {i > 0 && <Typography variant="muted">→</Typography>}
                  {why != null ? (
                    <Explainer tip={props.removeTip ? props.removeTip(why) : why} wrap>
                      {button}
                    </Explainer>
                  ) : (
                    button
                  )}
                  {props.extra?.(key)}
                </SortableKey>
              );
            })}
            {/* A div: an empty order may hold a ghost face to keep its height. */}
            {value.length === 0 && (
              <Typography variant="hint" component="div">
                {props.empty}
              </Typography>
            )}
          </OrderRow>
        </SortableContext>
        {/* Every key in use (`fixed`): no greyed row, and none of its room. */}
        {!props.fixed && !(props.hideSpent && props.options.every((k) => value.includes(k))) && (
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={row}>
            {props.options
              .filter((k) => !value.includes(k))
              .map((key) => {
                const why = blockedOf(key);
                const add = () => onChange([...value, key]);
                // A bare key out of use is its picture dimmed (a champion's
                // face), so a long pool stays one strip of faces.
                const button = props.bare ? (
                  <ButtonBase
                    key={String(key)}
                    disabled={why != null}
                    onClick={add}
                    sx={{
                      borderRadius: CONTROLS.badgeRadius,
                      opacity: CONTROLS.dimmedOpacity,
                      "&:hover, &.Mui-focusVisible": { opacity: 1 },
                    }}
                  >
                    {props.label(key)}
                  </ButtonBase>
                ) : (
                  <ToggleButton
                    key={String(key)}
                    value={String(key)}
                    selected={false}
                    disabled={why != null}
                    onChange={add}
                    sx={{ color: props.color?.(key) }}
                  >
                    {props.label(key)}
                  </ToggleButton>
                );
                return (
                  <SpareKey key={String(key)} id={`spare:${key}`} disabled={why != null}>
                    {why == null ? (
                      button
                    ) : (
                      <Explainer tip={why} wrap>
                        {button}
                      </Explainer>
                    )}
                  </SpareKey>
                );
              })}
          </Stack>
        )}
        {binned && <DropBin label={props.binLabel!} takes={(id) => !locked && ids.includes(id)} />}
      </DndContext>
    </Stack>
  );
}

/**
 * The bracket of a label that names SEVERAL rows of options:
 * a thin divider line down the left edge of the control column,
 * visible only when the column is taller than one row. Pure CSS, so nothing
 * jumps after paint: the line's height is `(column height - one row) * 1000`
 * clamped to the column — 0 for a one-row control, the full height beyond it.
 * Spread on the control column; it must be at least one row tall.
 */
export const bracketSx = (rowH: number) => ({
  position: "relative",
  minHeight: rowH,
  "&::before": {
    content: '""',
    position: "absolute",
    // Half the column gap (one spacing unit) left of the options.
    left: (theme: { spacing: (n: number) => string }) =>
      `calc(${theme.spacing(CONTROLS.gap.toolbar)} / -2)`,
    top: 0,
    width: "1px",
    height: `clamp(0px, calc((100% - ${rowH}px) * 1000), 100%)`,
    bgcolor: "divider",
  },
});

export function WrapRow(props: { children: ReactNode; sx?: object }) {
  return (
    <Stack
      direction="row"
      sx={{ alignItems: "center", flexWrap: "wrap", gap: CONTROLS.gap.wrap, ...props.sx }}
    >
      {props.children}
    </Stack>
  );
}

/**
 * The Card's corner ornament: a short L of molding
 * with a ◆ at its elbow, in the top two corners — the same mark the masthead
 * (`Wordmark`) and the app icon carry, so the three read as one hand.
 *
 * It is ONE SVG per corner, absolutely positioned INSIDE the card's border
 * and `inset` px in from it, which is what keeps the promise that decoration
 * never moves content: it is out of flow, it adds no height, and it cannot
 * overflow into a neighbouring grid cell. `aria-hidden` because it says
 * nothing a screen reader needs — the card's title already names the panel.
 */
function CardOrnament({ side }: { side: "left" | "right" }) {
  const { inset, arm, gem, stroke } = CONTROLS.cardOrnament;
  // The box holds the elbow plus both arms, with room for the gem's points to
  // stick out past the elbow on either side.
  const size = arm + gem;
  // The elbow — where the two arms meet AND where the gem sits. Its distance
  // from the box's outer corner is the gem's half-diagonal, so the diamond is
  // fully inside the box instead of clipping.
  const ex = side === "left" ? gem : size - gem;
  const ey = gem;
  const dir = side === "left" ? 1 : -1;
  return (
    <Box
      component="svg"
      aria-hidden
      viewBox={`0 0 ${size} ${size}`}
      sx={{
        position: "absolute",
        // Over the card's pinned head, which paints the card's ground.
        zIndex: 3,
        top: inset,
        [side]: inset,
        width: size,
        height: size,
        pointerEvents: "none",
        color: GOLD_LIT,
        ...ORNAMENT_GLINT_KEYFRAMES,
        "& .glint": {
          strokeDasharray: ORNAMENT_GLINT_DASH,
          strokeDashoffset: 16,
          animation: ORNAMENT_GLINT_ANIMATION,
          animationDelay: side === "left" ? "0s" : `${ORNAMENT_GLINT_CROSS_S}s`,
          [REDUCED_MOTION]: { display: "none" },
        },
      }}
    >
      {/* The L: down the side, then in along the top, meeting at the elbow. */}
      <path
        d={`M ${ex} ${ey + arm} L ${ex} ${ey} L ${ex + dir * arm} ${ey}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
      />
      {/* The glint rides the same L, in reading order across the card: up the
          left bracket and out along its top; in along the right one's top and
          down. A soft halo under a bright core. */}
      {[stroke * 3, stroke].map((w, i) => (
        <path
          key={w}
          className="glint"
          pathLength={100}
          d={
            side === "left"
              ? `M ${ex} ${ey + arm} L ${ex} ${ey} L ${ex + dir * arm} ${ey}`
              : `M ${ex + dir * arm} ${ey} L ${ex} ${ey} L ${ex} ${ey + arm}`
          }
          fill="none"
          stroke={GOLD_TITLE}
          strokeOpacity={i === 0 ? 0.25 : 0.9}
          strokeWidth={w}
          strokeLinecap="round"
        />
      ))}
      {/* The ◆ ON the elbow — the masthead's mark, capping the corner. */}
      <path
        d={`M ${ex} ${ey - gem} L ${ex + gem} ${ey} L ${ex} ${ey + gem} L ${ex - gem} ${ey} Z`}
        fill={GOLD_TITLE}
      />
    </Box>
  );
}

/**
 * A titled panel — the ONE section container, pages and settings tabs alike
 * (the groups all looked different despite similar
 * content). Gold section title, optional (i) beside it, and a `badge` slot
 * (StatusBadge or a small Button) right-aligned; the header height is
 * reserved so every card in a grid shares one header height no matter what
 * sits in the slot.
 *
 * Every card wears the gold corner ornament — it is
 * part of what a Card IS, not a decoration a call site opts into, which is
 * why there is no `ornate` prop to remember. `plain` exists for the rare
 * panel that must stay quiet; it is deliberately the awkward one to reach
 * for. The ornament rides on `Card`, NOT on the `MuiPaper` override, so
 * menus, hover plates and dropdowns — Papers all — stay undecorated.
 */
export function Card(props: {
  title: ReactNode;
  tip?: ReactNode;
  /** The tip holds a table (the effect examples): the wide plate. */
  tipWide?: boolean;
  badge?: ReactNode;
  /** THE CARD'S HEAD, beside its title row: what acts on the whole card
   *  (a Reset all, a filter or tool row) and, where the body is a table,
   *  the table's header row. Title row and head are ONE block that stays in
   *  view while any of the card does (`docs/ui-rules.md`, "One vertical
   *  scrollbar in a stack"): sticky under the page's head band
   *  (`STICKY_TOP`), on the card's own ground. */
  head?: ReactNode;
  /** The card stands for settings held elsewhere (a linked Optimizer card
   *  uses the team's): its body is left out and this line, beside the
   *  badge, says whose they are. */
  folded?: string;
  /** True = the card fills its host's height and hands the leftover space to
   *  its content, which owns the scrolling (a card that IS the screen — the
   *  piece inspector). Default false: the card is as tall as its content,
   *  which is what a grid of settings cards wants. */
  fill?: boolean;
  /** True = the card takes what is LEFT of a column that scrolls, but never
   *  less than its content: a list inside it that
   *  scrolls itself (`flex: 1` with a floor of its own) gets that space, and
   *  the column scrolls only once the floor no longer fits — one scrollbar
   *  for the list, a second only where it must. */
  grow?: boolean;
  /** True = go without the corner ornament. For a panel whose corners are
   *  already busy or which sits nested inside another framed surface. */
  plain?: boolean;
  /** True = the card is on display, not for editing: every control inside it
   *  is dead and greyed, while the title row — and the `badge` that is how
   *  you turn this OFF — stays live.
   *
   *  A native `<fieldset disabled>` does the work, not a prop threaded down
   *  each control. These cards nest popovers, stage
   *  pickers, chip rows and number fields several levels deep, and a prop
   *  that has to reach all of them is one `disabled` short of a hole the
   *  first time a control is added. The browser disables the whole SUBTREE,
   *  so a control added tomorrow is covered by construction.
   *
   *  A disabled fieldset also swallows clicks on everything inside, which is
   *  why the badge sits OUTSIDE it in the title row.
   *
   *  Not `pointer-events: none`: that leaves controls looking live and
   *  keyboard-reachable. A disabled fieldset takes them out of the tab order
   *  and tells a screen reader they are unavailable. */
  readOnly?: boolean;
  children: ReactNode;
}) {
  const ornate = !props.plain;
  // Alone in a `ScrollColumn`: the body scrolls under the title row. A card
  // that sizes its own scroller (`fill`, `grow`) keeps it: one bar a column.
  const loneKey = use(LoneInColumnContext);
  const lone = loneKey != null && !props.fill && !props.grow;
  const [keepRef, keepScroll] = useKeptScroll(lone ? loneKey || undefined : undefined);
  const [headEl, setHeadEl] = useState<HTMLDivElement | null>(null);
  const [bodyEl, setBodyEl] = useState<HTMLElement | null>(null);
  const setBody = useCallback(
    (el: HTMLElement | null) => {
      setBodyEl(el);
      keepRef(el);
    },
    [keepRef],
  );
  // What sticks inside the body (a sub tab strip, a table's header row)
  // stands under this head: the body tells them how tall it is. A lone
  // card's body is a scroll box of its own, under the head, not around it.
  useLayoutEffect(() => {
    if (!headEl || !bodyEl) return;
    if (lone) {
      bodyEl.style.removeProperty(CARD_HEAD_H);
      return;
    }
    const write = () => {
      const outer = parseFloat(getComputedStyle(headEl).getPropertyValue(CARD_HEAD_H)) || 0;
      bodyEl.style.setProperty(CARD_HEAD_H, `${outer + headEl.offsetHeight}px`);
    };
    write();
    const ro = new ResizeObserver(write);
    ro.observe(headEl);
    return () => ro.disconnect();
  }, [headEl, bodyEl, lone]);
  const card = (
    <Paper
      data-lone-card={lone || undefined}
      sx={{
        p: 2,
        // Its pinned head and its corners layer inside the card alone.
        isolation: "isolate",
        ...(ornate ? { position: "relative" } : null),
        ...(props.fill
          ? { ...FILL_HEIGHT, display: "flex", flexDirection: "column", ...cardScrollEnd(2) }
          : null),
        ...(props.grow ? { flex: "1 0 auto", display: "flex", flexDirection: "column" } : null),
        // Its bottom padding moves into the body, so the bar runs down to
        // the frame and what scrolls ends with the padding inside.
        ...(lone ? { display: "flex", flexDirection: "column", minHeight: 0, pb: 0 } : null),
      }}
    >
      {ornate && (
        <>
          <CardOrnament side="left" />
          <CardOrnament side="right" />
        </>
      )}
      <Box
        ref={setHeadEl}
        data-card-head=""
        sx={{
          ...CARD_HEAD_STICKY,
          // Padding, not margin: the gap under the head is painted, so the
          // rows scrolling under it never show between head and body.
          pb: props.folded != null ? 0 : 1.5,
          // The title row keeps its natural height; only the body grows.
          ...(props.fill || lone ? { flexShrink: 0 } : null),
        }}
      >
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            // Too narrow for the title AND its controls, the controls take the
            // next line rather than squeezing the title to "P…" or running
            // their labels out of their buttons.
            flexWrap: "wrap",
            columnGap: CONTROLS.gap.toolbar,
            rowGap: CONTROLS.gap.wrap,
            minHeight: CONTROLS.buttonHeight,
          }}
        >
          <SectionTitle>
            {props.title}
            {props.tip != null && <InfoTip tip={props.tip} wide={props.tipWide} />}
          </SectionTitle>
          {props.folded != null && (
            <Typography variant="hint" sx={{ ml: "auto" }}>
              {props.folded}
            </Typography>
          )}
          {/* The header's end slot, named for the layout survey: what stands
              here stands at the title row's end by design. Lays out nothing. */}
          {props.badge != null && (
            <Box sx={{ display: "contents" }} data-card-badge>
              {props.badge}
            </Box>
          )}
        </Stack>
        {props.head != null && <Box sx={{ mt: CONTROLS.gap.toolbar }}>{props.head}</Box>}
      </Box>
      {/* ONE rhythm for a card's rows (the vertical
          gaps differed card to card). The children used to be laid out bare,
          so the distance between two rows was whatever their CONTROLS happened
          to measure — a toggle group came out 29px against a number field's
          37, and a Switch's own 8px margin pushed its rows further apart
          again. A stack with one gap means a card reads as an even list
          whatever inputs it holds. */}
      {props.folded != null ? null : props.fill ? (
        <Box
          ref={setBodyEl}
          component={props.readOnly ? "fieldset" : "div"}
          disabled={props.readOnly || undefined}
          sx={{
            ...CARD_BODY_STICKY,
            ...FLEX_FILL,
            display: "flex",
            flexDirection: "column",
            gap: CONTROLS.gap.toolbar,
            ...(props.readOnly ? READ_ONLY_BODY : null),
          }}
        >
          {props.children}
        </Box>
      ) : (
        <Stack
          ref={setBody}
          component={props.readOnly ? "fieldset" : "div"}
          disabled={props.readOnly || undefined}
          data-lone-body={lone || undefined}
          onScroll={lone ? keepScroll : undefined}
          sx={{
            ...CARD_BODY_STICKY,
            gap: CONTROLS.gap.toolbar,
            ...(props.grow ? { flex: 1 } : null),
            ...(lone
              ? {
                  ...SCROLL_OWN,
                  minHeight: 0,
                  overflowY: "auto",
                  scrollbarGutter: "stable",
                  pb: 2,
                }
              : null),
            ...(props.readOnly ? READ_ONLY_BODY : null),
          }}
        >
          {props.children}
        </Stack>
      )}
    </Paper>
  );
  return (
    <LabelNeedScope>
      {/* A card inside this one is never the column's lone card. */}
      {loneKey == null ? card : <LoneInColumnContext value={null}>{card}</LoneInColumnContext>}
    </LabelNeedScope>
  );
}

/** A `<fieldset>` used purely to disable a subtree still arrives with the
 *  browser's own border, margin and padding, which would draw a second frame
 *  inside the card. Stripped back to a plain block, plus the one thing the
 *  state has to SAY: the whole body reads as unavailable, matching how MUI
 *  dims a single disabled control. */
const READ_ONLY_BODY = {
  border: 0,
  m: 0,
  p: 0,
  minWidth: 0,
  opacity: CONTROLS.dimmedOpacity,
} as const;

/** A card's own key, out of the path `Children.toArray` writes around it
 *  (".$run", or ".2:$run" for a card inside an array). */
const keyOfCard = (el: ReactElement, i: number) => {
  const k = String(el.key ?? i);
  return k.includes("$") ? k.slice(k.lastIndexOf("$") + 1) : k.replace(/^\./, "");
};

function laneCountFor(w: number, gap: number, max: number) {
  return Math.max(1, Math.min(max, Math.floor((w + gap) / (WIDTH.lane.min + gap))));
}

/**
 * Cards in LANES, the replacement for CSS
 * columns. The lane count comes from the board's own width (lanes 430–600
 * px). Each band is packed as short as it can be (`packLanes`), or by the
 * page's table; the placement then HOLDS: it settles while the cards load and
 * is frozen from the first press or key inside the board until the lane
 * count or the card set changes, so a card that grows pushes only the cards
 * below it in its own lane. A span (`isSpan`) cuts the board into bands.
 *
 * Every band is a grid of 1 px rows with each card spanning its measured
 * height in its lane's column (`dense`), so cards keep their DOM order — the
 * reading and tab order — and are never remounted.
 *
 * `sections`: the cards grouped under headings (`headings`, Settings). With
 * one lane, `pick` shows ONE section at a time under a `sub` tab strip —
 * "which part am I looking at" is tabs; `only` does the same, chosen by the
 * page.
 */
/** A board in columns: the heights its cards last measured, by its name and
 *  its cards, for the session (`CardBoard`). */
const laneHeights = new Map<string, ReadonlyMap<string, number>>();

function CardBoard(props: {
  children: ReactNode;
  isSpan: (el: ReactElement) => boolean;
  lanes?: LaneTable;
  /** Keys of cards that take two lanes when there are `wideFrom` or more
   *  (default two). */
  wide?: string[];
  wideFrom?: number;
  /** At most this many lanes, each as wide as the board then allows: for a
   *  tab whose few cards cannot pack even in more (Slots & Glyphs). */
  maxLanes?: number;
  sections?: BoardSection[];
  headings?: boolean;
  only?: string | null;
  pick?: boolean;
  pickLabel?: string;
  /** With two lanes or more, every section's cards in ONE band, each card
   *  marked with its section (Settings: the tab strip names the part in
   *  view; the cards pack as short as the old columns did). */
  merge?: boolean;
  /** Each lane a COLUMN that scrolls on its own (`ScrollColumn`), its
   *  scroll kept under this name: for a board whose host gives it the
   *  window's height (`docs/ui-rules.md`, "Each column scrolls on its
   *  own"). Only with two lanes or more, one band shown, no span, no wide
   *  card and no heading: otherwise the board scrolls as one. */
  columns?: string;
}) {
  const gap = CONTROLS.layout.boardGap;
  const [ref, width] = useBoxWidth();
  const n = width ? laneCountFor(width, gap, props.maxLanes ?? 4) : 1;
  const [picked, setPicked] = useState<string | null>(null);

  // Keyed children are the point here: a lane table names cards by key.
  // eslint-disable-next-line @eslint-react/no-children-to-array -- cards are placed by their React key
  const items = Children.toArray(props.children).filter(isValidElement) as ReactElement[];
  const keyed = items.map((el, i) => ({ el, key: keyOfCard(el, i) }));

  const [host, setHost] = useState<HTMLElement | null>(null);
  const setBoth = useCallback(
    (el: HTMLElement | null) => {
      ref(el);
      setHost(el);
    },
    [ref],
  );

  const pickMode = props.sections != null && props.pick === true && n === 1;
  type Band = { id: string; title?: string; lanes?: LaneTable; cards: typeof keyed };
  const bands: Band[] = [];
  const merged = props.merge === true && n >= 2 && props.sections != null;
  const sectionOf = new Map<string, string>();
  for (const sec of props.sections ?? []) for (const k of sec.keys) sectionOf.set(k, sec.id);
  if (merged) {
    const order = props.sections!.flatMap((sec) => sec.keys);
    const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
    bands.push({ id: "all", cards: [...keyed].sort((x, y) => rank(x.key) - rank(y.key)) });
  } else if (props.sections && (props.headings || pickMode || props.only != null)) {
    const inSection = new Set(props.sections.flatMap((sec) => sec.keys));
    for (const sec of props.sections)
      bands.push({
        id: sec.id,
        title: sec.title,
        lanes: sec.lanes,
        cards: sec.keys.flatMap((k) => keyed.filter((c) => c.key === k)),
      });
    const rest = keyed.filter((c) => !inSection.has(c.key));
    if (rest.length) bands[bands.length - 1]!.cards.push(...rest);
  } else {
    let cur: Band = { id: "0", lanes: props.lanes, cards: [] };
    for (const c of keyed) {
      if (props.isSpan(c.el)) {
        if (cur.cards.length) bands.push(cur);
        bands.push({ id: `span-${c.key}`, cards: [c] });
        cur = { id: `after-${c.key}`, lanes: props.lanes, cards: [] };
      } else cur.cards.push(c);
    }
    if (cur.cards.length) bands.push(cur);
  }

  const shownId = props.only ?? (pickMode ? (picked ?? bands[0]?.id ?? null) : null);
  const shown = shownId != null ? bands.filter((b) => b.id === shownId) : bands;
  const wide = new Set(n >= Math.max(2, props.wideFrom ?? 2) ? (props.wide ?? []) : []);
  const laneMode =
    props.columns != null &&
    n >= 2 &&
    shown.length === 1 &&
    !(shown[0]!.title && props.headings && shownId == null && !merged) &&
    !shown[0]!.cards.some((c) => wide.has(c.key) || props.isSpan(c.el));

  // Measured heights by key, kept current by a ResizeObserver on every card.
  const sig = `${n}|${keyed.map((c) => c.key).join(",")}`;
  const shownKey = props.only ?? (pickMode ? (picked ?? "") : "");
  const [heights, setHeights] = useState<{ sig: string; of: ReadonlyMap<string, number> }>(() => ({
    sig: "",
    of: new Map(),
  }));

  // Placement: the table's, or packed — and held once the user acts here.
  const tableLane = (b: Band, k: string) =>
    b.lanes?.[n]?.findIndex((lane) => lane.includes(k)) ?? -1;
  const [held, setHeld] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{
    sig: string;
    at: ReadonlyMap<string, number>;
    of: ReadonlyMap<string, number>;
  } | null>(null);
  // Held for the cards on screen: another section shown is placed afresh.
  const holdKey = `${sig}|${shownKey}`;
  // Columns come back where they were (a tab switch): placed by the heights
  // they last measured, before they measure again.
  const keptKey = laneMode ? `${props.columns}|${holdKey}` : null;
  const of = heights.sig === sig ? heights.of : keptKey ? laneHeights.get(keptKey) : undefined;
  if (of && held !== holdKey && placed?.of !== of) {
    const at = new Map<string, number>();
    for (const b of bands) {
      const free = b.cards.filter((c) => tableLane(b, c.key) < 0);
      for (const [k, l] of packLanes(
        free.map((c) => ({
          key: c.key,
          h: of.get(c.key) ?? 0,
          span: wide.has(c.key) ? 2 : 1,
        })),
        n,
        gap,
      ))
        at.set(k, l);
    }
    // In columns a card that changes column is mounted afresh, and measures
    // anew while it settles (its rows, its labels): a placement that moved
    // the cards on every new height would move them again, and again. So
    // the cards move only for a board shorter by more than a gap.
    const tallest = (by: ReadonlyMap<string, number>) => {
      const sum = new Map<number, number>();
      for (const [k, l] of by) sum.set(l, (sum.get(l) ?? 0) + (of.get(k) ?? 0) + gap);
      return Math.max(0, ...sum.values());
    };
    if (laneMode && placed?.sig === sig && tallest(at) >= tallest(placed.at) - gap)
      setPlaced({ ...placed, of });
    else setPlaced({ sig, at, of });
  }
  const laneOf = (b: Band, k: string, i: number) => {
    const fixed = tableLane(b, k);
    if (fixed >= 0) return Math.min(fixed, n - 1);
    if (placed?.sig === sig) return placed.at.get(k) ?? 0;
    // In columns a card that changes lane is remounted: until the new
    // placement, a card stays where it was.
    const was = laneMode ? placed?.at.get(k) : undefined;
    return was != null ? Math.min(was, n - 1) : i % n;
  };
  const laneSig = laneMode
    ? shown[0]!.cards.map((c, i) => laneOf(shown[0]!, c.key, i)).join(",")
    : "";
  useLayoutEffect(() => {
    if (!host) return;
    const measure = () => {
      const of = new Map<string, number>();
      for (const el of host.querySelectorAll<HTMLElement>("[data-board-key]")) {
        // A card alone in its column is cut to it: it counts whole, or the
        // lanes would repack each time the window gets shorter.
        const body = el.querySelector<HTMLElement>("[data-lone-body]");
        const cut = body ? body.scrollHeight - body.clientHeight : 0;
        of.set(el.dataset.boardKey!, Math.ceil(el.getBoundingClientRect().height + cut));
      }
      return of;
    };
    // A layout measurement has to be taken after layout: the pass the
    // placement below waits for.
    const first = measure();
    if (keptKey) laneHeights.set(keptKey, first);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the one measure pass per lane count
    setHeights({ sig, of: first });
    const ro = new ResizeObserver(() =>
      setHeights((was) => {
        const of = measure();
        const same = was.of.size === of.size && [...of].every(([k, v]) => was.of.get(k) === v);
        return same ? was : { sig: was.sig, of };
      }),
    );
    for (const el of host.querySelectorAll("[data-board-key]")) ro.observe(el);
    return () => ro.disconnect();
    // `shownKey`: a section shown alone brings cards of its own to measure;
    // `laneSig`: a card moved to another column is a new box to observe.
  }, [host, sig, shownKey, laneSig, keptKey]);

  const renderBand = (b: Band) => {
    if (laneMode) {
      const cols = Array.from({ length: n }, () => [] as typeof b.cards);
      b.cards.forEach((c, i) => cols[laneOf(b, c.key, i)]!.push(c));
      return (
        <ColumnsRow
          key={b.id}
          sx={{
            display: "grid",
            gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
            gridTemplateRows: "minmax(0, 1fr)",
            columnGap: `${gap}px`,
            height: "100%",
            maxWidth: props.maxLanes ? undefined : n * WIDTH.lane.max + (n - 1) * gap,
          }}
        >
          {cols.map((cards, l) => (
            <ScrollColumn key={l} lane={l} keep={`${props.columns}/${n}/${l}`}>
              {cards.map((c) => (
                <Box
                  key={c.key}
                  data-board-key={c.key}
                  data-board-card=""
                  data-board-section={merged ? sectionOf.get(c.key) : undefined}
                  sx={{ minWidth: 0 }}
                >
                  {c.el}
                </Box>
              ))}
            </ScrollColumn>
          ))}
        </ColumnsRow>
      );
    }
    if (b.cards.length === 1 && props.isSpan(b.cards[0]!.el))
      return (
        <Box key={b.id} sx={{ mb: CONTROLS.gap.section }}>
          {b.cards[0]!.el}
        </Box>
      );
    return (
      <Box
        key={b.id}
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
          gridAutoRows: "1px",
          gridAutoFlow: "row dense",
          columnGap: `${gap}px`,
          maxWidth: props.maxLanes ? undefined : n * WIDTH.lane.max + (n - 1) * gap,
        }}
      >
        {b.cards.map((c, i) => {
          const span = wide.has(c.key) ? 2 : 1;
          const h = heights.of.get(c.key) ?? 0;
          return (
            <Box
              key={c.key}
              data-board-key={c.key}
              data-board-card=""
              data-board-section={merged ? sectionOf.get(c.key) : undefined}
              sx={{
                gridColumn: `${laneOf(b, c.key, i) + 1} / span ${span}`,
                gridRowEnd: `span ${Math.max(1, h + gap)}`,
                alignSelf: "start",
                minWidth: 0,
              }}
            >
              {c.el}
            </Box>
          );
        })}
      </Box>
    );
  };

  const hold = () => {
    if (held !== holdKey) setHeld(holdKey);
  };
  return (
    <Box
      ref={setBoth}
      onPointerDownCapture={hold}
      onKeyDownCapture={hold}
      sx={
        laneMode
          ? {
              // The host's height, less the page's gap under it: a column
              // reaches into the gap for its bar (`SCROLL_END`). The gap is
              // the host's own, which a scroll box above zeroes for its
              // children.
              "&&": { "--rm-end": "inherit" },
              height: "calc(100% - var(--rm-end, 0px))",
              "& > [data-board-section]": { height: "100%" },
            }
          : undefined
      }
    >
      {pickMode && props.only === undefined && props.sections && (
        <Box sx={{ mb: CONTROLS.gap.section }}>
          <ViewTabs
            sub
            value={shownId ?? ""}
            onChange={setPicked}
            ariaLabel={props.pickLabel ?? ""}
            tabs={props.sections.map((sec) => ({ value: sec.id, label: sec.title }))}
          />
        </Box>
      )}
      {shown.map((b) =>
        merged ? (
          renderBand(b)
        ) : b.title && props.headings && shownId == null ? (
          <Box
            key={b.id}
            data-board-section={b.id}
            sx={{ scrollMarginTop: CONTROLS.layout.anchorMargin }}
          >
            <Typography variant="caps" component="h2" sx={{ display: "block", my: 1 }}>
              {b.title}
            </Typography>
            {renderBand(b)}
          </Box>
        ) : (
          <Box key={b.id} data-board-section={b.id}>
            {renderBand(b)}
          </Box>
        ),
      )}
    </Box>
  );
}

/**
 * A side rail that becomes a BAR when the
 * content beside it would get fewer than two lanes: the bar holds the one
 * press and a key figure or two, and "Details" opens the rail's whole content
 * in a `Sheet`. On a phone the bar sits at the bottom, above the nav bar, and
 * the sheet comes from the bottom. Wider, the rail stands as before.
 */
export function RailOrBar(props: {
  main: ReactNode;
  rail: ReactNode;
  /** The bar's content: the primary press and its key figures. */
  bar: ReactNode;
  /** The sheet's heading (default: "Details", the bar's own press). */
  heading?: ReactNode;
  railWidth: number;
  railSx?: object;
  mainSx?: object;
  hideMain?: boolean;
  hideRail?: boolean;
  /** `main` and `rail` arrive as finished columns (the Optimizer's). */
  bare?: boolean;
}) {
  const gap = CONTROLS.layout.boardGap;
  const [ref, width] = useBoxWidth();
  const [open, setOpen] = useState(false);
  const t = useT();
  // One side hidden (a manual's shot of the rail's cards alone): nothing to fold.
  const barMode =
    !props.hideMain &&
    !props.hideRail &&
    width > 0 &&
    width - props.railWidth - gap < 2 * WIDTH.lane.min + gap;
  const phone = width > 0 && width < WIDTH.phone;
  if (!barMode && props.bare)
    return (
      <Stack
        ref={ref}
        direction="row"
        sx={{ flex: 1, minHeight: 0, alignItems: "stretch", gap: CONTROLS.gap.section }}
      >
        {props.main}
        {props.rail}
      </Stack>
    );
  if (!barMode)
    return (
      <Stack ref={ref} direction="row" sx={{ flex: 1, minHeight: 0, gap: CONTROLS.gap.section }}>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: props.hideMain ? "none" : undefined,
            ...props.mainSx,
          }}
        >
          {props.main}
        </Box>
        <Stack
          data-testid="farm-rail"
          spacing={CONTROLS.gap.section}
          sx={{
            width: props.railWidth,
            flexShrink: 0,
            display: props.hideRail ? "none" : undefined,
            ...props.railSx,
          }}
        >
          {props.rail}
        </Stack>
      </Stack>
    );
  const bar = (
    <Stack
      direction="row"
      data-testid="rail-bar"
      sx={{
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        flexWrap: "wrap",
        px: CONTROLS.pad.roomy,
        py: CONTROLS.pad.box,
        bgcolor: "background.paper",
        border: CONTROLS.hairline,
        borderColor: "divider",
        ...ROUNDED,
      }}
    >
      {props.bar}
      {/* Right after the figures it details, never flung to the far end. */}
      <Button onClick={() => setOpen(true)}>{t("common.details")}</Button>
    </Stack>
  );
  return (
    <Stack ref={ref} sx={{ flex: 1, minHeight: 0, gap: CONTROLS.gap.section }}>
      {!phone && bar}
      <Box
        sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", ...props.mainSx }}
      >
        {props.main}
      </Box>
      {/* Pinned to the window's foot: the page scrolls on a phone. */}
      {phone && <Box sx={{ position: "sticky", bottom: 0, zIndex: 2 }}>{bar}</Box>}
      <Sheet
        anchor={phone ? "bottom" : "right"}
        open={open}
        onClose={() => setOpen(false)}
        heading={props.heading ?? t("common.details")}
        width={props.railWidth + CONTROLS.layout.sheetPad}
      >
        <Stack spacing={CONTROLS.gap.section}>{props.rail}</Stack>
      </Sheet>
    </Stack>
  );
}

/** A wrapper that renders `CardSpan` itself for some props (`Block wide`):
 *  the board reads its element, not what it renders, so the wrapper says
 *  when it spans. */
export type SpansBoard = { spansBoard?: (props: unknown) => boolean };

/**
 * The settings-card field: cards in LANES (`CardBoard`), each lane a column
 * the cards stack in, so a short card never hangs a hole under itself the
 * height of a tall neighbour.
 *
 * `fill` is the OTHER layout and stays a grid: one card that owns the
 * viewport's leftover height (the piece inspector) and hands it to its own
 * scrolling body. Height is the point there, so there is nothing to balance.
 */
export function CardGrid(props: {
  children: ReactNode;
  fill?: boolean;
  /** Which card sits in which lane. */
  lanes?: LaneTable;
  wide?: string[];
  sections?: BoardSection[];
  headings?: boolean;
  only?: string | null;
  /** One lane: one section at a time, under its own tab strip. */
  pick?: boolean;
  pickLabel?: string;
  merge?: boolean;
  wideFrom?: number;
  maxLanes?: number;
  /** Each lane scrolls on its own, its scroll kept under this name
   *  (`CardBoard`'s `columns`). */
  columns?: string;
}) {
  if (!props.fill)
    return (
      <CardBoard
        columns={props.columns}
        maxLanes={props.maxLanes}
        isSpan={(el) =>
          el.type === CardSpan || ((el.type as SpansBoard).spansBoard?.(el.props) ?? false)
        }
        lanes={props.lanes}
        wide={props.wide}
        sections={props.sections}
        headings={props.headings}
        only={props.only}
        pick={props.pick}
        pickLabel={props.pickLabel}
        merge={props.merge}
        wideFrom={props.wideFrom}
      >
        {props.children}
      </CardBoard>
    );
  return (
    <Box
      sx={{
        display: "grid",
        // `min(100%, …)`: a box narrower than the floor (a phone) is one
        // column of its own width, never a card cut at its edge.
        gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${CONTROLS.cardGrid.minW}px), 1fr))`,
        gap: CONTROLS.gap.section,
        // A filling grid wants the stretch a content grid does not, and a
        // row that can actually grow (`1fr`, not the content-sized default).
        ...FILL_HEIGHT,
        alignItems: "stretch",
        gridTemplateRows: "1fr",
      }}
    >
      {props.children}
    </Box>
  );
}

/** CardGrid placement wrapper: this card takes the full width — a band of
 *  its own that the lanes restart under. `fill` instead hands the row's
 *  height down, for the one card that owns the viewport. */
export function CardSpan(props: { children: ReactNode; fill?: boolean }) {
  return (
    <Box sx={props.fill ? { gridColumn: "1 / -1", ...FILL_HEIGHT } : undefined}>
      {props.children}
    </Box>
  );
}

/**
 * Scroll container for a wide table (house rule: wide content owns its
 * overflow — the page never scrolls sideways). `stickyFirstCol` pins the
 * first column over the horizontally scrolling rest, on the card's own
 * background — for sheet tables whose row labels must never scroll away.
 */
export function TableScroller(props: { stickyFirstCol?: boolean; children: ReactNode }) {
  return (
    <Box
      sx={{
        overflowX: "auto",
        // A scroll box of its own both ways (`overflow-x` makes it one):
        // its header row sticks to it.
        ...SCROLL_OWN,
        // `alignSelf: flex-start` + `maxWidth: 100%` alone does NOT clamp: as
        // a flex item the box is sized from its CONTENT (min-content floor =
        // the whole table), and the percentage resolves against a parent that
        // is itself already overflowing — so the Stats sheet grew past the
        // pane and simply clipped, with no scrollbar to reach the cut columns.
        // `minWidth: 0` removes that floor, and
        // stretching to the line makes 100% mean the pane's real width.
        alignSelf: "stretch",
        minWidth: 0,
        maxWidth: "100%",
        ...(props.stickyFirstCol
          ? {
              "& td:first-of-type, & th:first-of-type": {
                position: "sticky",
                left: 0,
                zIndex: 1,
                bgcolor: "background.paper",
              },
              // Over the sticky header's other cells, which scroll under it.
              "& thead th:first-of-type": { zIndex: 3 },
            }
          : {}),
      }}
    >
      {props.children}
    </Box>
  );
}

/** A field row's label share: one third of the row (`labelFr` of the two). */
const LABEL_THIRD_PCT =
  (100 * CONTROLS.fieldRow.labelFr) / (CONTROLS.fieldRow.labelFr + CONTROLS.fieldRow.controlFr);
/** A field label's one-line copy, laid out unseen for its width. */
const ONE_LINE_PROBE = {
  position: "absolute",
  left: "0",
  top: "0",
  display: "inline-flex",
  alignItems: "center",
  whiteSpace: "nowrap",
  width: "max-content",
  visibility: "hidden",
  pointerEvents: "none",
} as const;

/** A card's field rows share ONE label
 *  column. Each row reports the width its label needs on one line; the card
 *  answers the widest, and every row sizes its label track from it — a third
 *  of the row (never past `labelMaxW`) as before, wider only where a label
 *  needs it, never past `labelMaxPct`. One width per card, so its labels
 *  stay aligned. */
type LabelNeed = { report: (id: symbol, px: number) => void; px: number };
const LabelNeedContext = createContext<LabelNeed | null>(null);

function LabelNeedScope({ children }: { children: ReactNode }) {
  const needsRef = useRef(new Map<symbol, number>());
  const [px, setPx] = useState(0);
  const report = useCallback((id: symbol, need: number) => {
    if (need > 0) needsRef.current.set(id, need);
    else needsRef.current.delete(id);
    const widest = Math.max(0, ...needsRef.current.values());
    setPx((was) => (was === widest ? was : widest));
  }, []);
  const value = useMemo(() => ({ report, px }), [report, px]);
  return <LabelNeedContext value={value}>{children}</LabelNeedContext>;
}

/**
 * The ONE labelled settings row (no more ad-hoc
 * label/field packing): label in a fixed column so every value in a card
 * lines up, controls in a dense wrapping row beside it. Rows keep a minimum
 * control height so text-only and field rows sit on the same rhythm.
 */
export function FieldRow(props: {
  label: ReactNode;
  /** The row's name for a screen reader when `label` is not plain text. */
  name?: string;
  /** The label's ink, for a row that names a STAT — `solverAxisColor(axis)`,
   *  the one palette every stat value in the app is drawn in.
   *
   *  A prop rather than a coloured `<span>` passed as `label`: the ellipsis
   *  unroll below is a `title` that only survives a STRING label, and a card
   *  of colour-wrapped labels would silently lose it on every long one. */
  labelColor?: string;
  tip?: ReactNode;
  /** A small marker BESIDE the label, inside the label row's own height — for
   *  a verdict about the row's value that must be visible without a hover
   *  (a path that did not resolve). It rides here rather than under the
   *  control on purpose: a line that appears once an async answer lands
   *  reflows the whole card, and settings answers arrive after the paint. */
  badge?: ReactNode;
  /** A FIXED label column (px) instead of the one-third ratio — for a card
   *  whose labels are all short and known (the glyph sheet's stat names),
   *  where a third of the row is empty space between a two-character name
   *  and its control. Opt-in: the ratio stays the
   *  default, because a prose label needs the room. */
  labelWidth?: number;
  /** The game's picture(s) of what the row is about, before its name: the
   *  icon a player looks for in the game. */
  icon?: ReactNode;
  /** The control takes the whole width it is given (a path field): on a
   *  phone it goes under the label at the full line, never a stub. */
  fill?: boolean;
  children: ReactNode;
}) {
  // What this row's label needs on one line (`LabelNeedScope`).
  const scope = use(LabelNeedContext);
  const report = scope?.report;
  const [id] = useState(() => Symbol("fieldRow"));
  const [ownNeed, setOwnNeed] = useState(0);
  const probeRef = useRef<HTMLDivElement>(null);
  const measured = props.labelWidth == null;
  useLayoutEffect(() => {
    const el = probeRef.current;
    if (!measured || !el) return;
    const measure = () => {
      // The label laid out on ONE line: a copy, unseen, gone again in the
      // same frame — so the page never holds the label, its tip or its
      // badge twice.
      const copy = el.cloneNode(true) as HTMLElement;
      Object.assign(copy.style, ONE_LINE_PROBE);
      el.after(copy);
      const need = Math.ceil(copy.getBoundingClientRect().width);
      copy.remove();
      if (report) report(id, need);
      else setOwnNeed(need);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      report?.(id, 0);
    };
  }, [measured, report, id]);
  const need = scope ? scope.px : ownNeed;
  return (
    <Box
      // The row is its label's control: a group NAMED by the label, so a
      // screen reader says what the switch or field is for, and a spec finds
      // the row by that name (`fieldRow` in tests/playwright/fieldRow.ts)
      // rather than by counting the divs around it.
      {...((typeof props.label === "string" || props.name != null) && {
        role: "group",
        "aria-label": typeof props.label === "string" ? props.label : props.name,
      })}
      sx={{
        display: "grid",
        // The row is a RATIO, not a fixed label column: one third names the
        // setting, two thirds hold the control and its unit.
        // A fixed 180px label ate more than half of a minimum
        // card, so triples ("Collection / Vault / Reserve", "0 / % of Max HP /
        // Flat") broke onto three lines even at full window width.
        //
        // `minmax(0, …fr)` on BOTH tracks, never a bare `1fr`: a grid track's
        // implicit min-width is `auto`, i.e. its content's minimum — so a wide
        // control pushed the row past the card's edge instead of wrapping
        // ("Reserve" hanging outside the card). Zero
        // floor = the track may shrink, and the WrapRow below wraps as
        // designed.
        //
        // The label's cap is a PERCENTAGE ceiling on the track, never
        // `min(1fr, …px)`: `fr` is illegal inside `min()`, which makes the
        // WHOLE `grid-template-columns` declaration invalid — the browser
        // drops it silently, the grid falls back to one column, and every
        // control stacks under its label (confirmed by
        // reading computed style: one track, not two). `min(33.33%, 200px)` is
        // valid and says the same thing: a third, and never more than 200px,
        // past which a label sits marooned from the control it names. The
        // control track keeps the `fr` so it absorbs all the slack.
        gridTemplateColumns: props.labelWidth
          ? `minmax(0, ${props.labelWidth}px) minmax(0, 1fr)`
          : measured
            ? // The third (capped as below), or what the card's
              // widest label needs on one line, whichever is wider — never
              // past `labelMaxPct` of the row.
              `minmax(0, min(${CONTROLS.fieldRow.labelMaxPct}%, max(min(${LABEL_THIRD_PCT}%, ` +
              `${CONTROLS.fieldRow.labelMaxW}px), ${need}px))) minmax(0, 1fr)`
            : `minmax(0, min(${LABEL_THIRD_PCT}%, ${CONTROLS.fieldRow.labelMaxW}px)) minmax(0, 1fr)`,
        // TOP-aligned: a label over several rows of
        // options sits on the FIRST row, never centred against the block. The
        // label and the control column are both one row tall at least, so a
        // one-row control still lines up exactly as before.
        alignItems: "start",
        columnGap: CONTROLS.gap.toolbar,
        // EVERY ROW IS THE SAME HEIGHT, whatever control it holds (the gaps
        // between rows differed card to card).
        // A card is a list of settings and should read as an even rhythm, but
        // the controls disagree about their own size — a toggle group came out
        // 29px against a number field's 37 — and MUI's Switch adds an 8px top
        // margin of its own, which pushed its rows further apart again.
        //
        // Fixing it HERE rather than per control: the row owns the rhythm, so
        // a card cannot fall out of it by choosing a different input, and the
        // margin is neutralised on the way in rather than fought at each call
        // site.
        minHeight: CONTROLS.fieldRow.height,
        // A phone's card has no room for a
        // label TRACK. The label and a short control share the line, the
        // control at its end (so every switch of a card stands in one
        // column); a control too wide for the line goes under the label.
        [`html[${TOUCH_ATTR}] &`]: {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: CONTROLS.gap.toolbar,
          "& > :first-of-type": { flex: `1 1 ${CONTROLS.layout.phoneLabelW}px` },
          "& > :last-child": {
            flex: props.fill ? "1 1 100%" : "0 1 auto",
            minWidth: 0,
            maxWidth: "100%",
          },
        },
      }}
    >
      {/* A field label NAMES its control — it is the row's content, not an
          aside about it, so it reads at full strength (at the quiet voice it looked disabled).
          
          It may take TWO lines before it gives up. It
          used to be pinned to one, so a label a few characters too long
          ellipsed straight away and read as broken — "Keep unnamed tea…" over
          a third of empty row. Two lines fit almost every label this app has;
          past that it ellipses and unrolls on the `MeasuredHover` below —
          which arms only once the clamp has actually cut something.

          The row's `minHeight` is unchanged, so a one-line label still sits in
          the same rhythm as its neighbours — only a genuinely long one makes
          its own row taller, which is the honest thing for it to do. */}
      {/* A `div`, not the variant's `<p>`: `label` is any node, and a
          FormControlLabel brings its own `<p>` — `<p>` in `<p>` is invalid
          HTML and React warns on every render. */}
      <Typography
        ref={probeRef}
        variant="body"
        component="div"
        sx={{
          display: "flex",
          alignItems: "center",
          minHeight: CONTROLS.fieldRow.height,
          minWidth: 0,
        }}
      >
        {/* The render-prop form: this row's DOM shape is walked by specs that
            count levels up from the label, so the hover adds no node of its
            own — the ref rides the clamp element that was already here. */}
        <LabelIcon icon={props.icon} />
        <MeasuredHover label={typeof props.label === "string" ? props.label : ""}>
          {(ref) => (
            <Box
              component="span"
              ref={ref}
              sx={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                color: props.labelColor,
                // The two-line clamp. `-webkit-box` is what every browser
                // implements (Firefox included, since 68) — there is no
                // unprefixed spelling of "ellipse after N lines", and
                // `line-clamp` alone is still not shipped anywhere the app runs.
                display: "-webkit-box",
                // Deprecated, yet `-webkit-line-clamp` needs it: no engine clamps without it.
                // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
              }}
            >
              {props.label}
            </Box>
          )}
        </MeasuredHover>
        {props.tip != null && <InfoTip tip={props.tip} />}
        {props.badge != null && (
          <Box component="span" sx={{ display: "inline-flex", ml: 0.5, flexShrink: 0 }}>
            {props.badge}
          </Box>
        )}
      </Typography>
      {/* MUI gives some inputs a margin of their own (a Switch adds 8px on
          top), which would push one row taller than its neighbours. The row
          owns its own rhythm, so that margin is dropped here rather than
          fought at every call site. */}
      <WrapRow
        sx={{
          "& > *": { my: 0, ...(props.fill && { flex: 1, minWidth: 0 }) },
          ...bracketSx(CONTROLS.fieldRow.height),
          // A one-row control stays centred in the row; a taller one fills it.
          alignContent: "center",
        }}
      >
        {props.children}
      </WrapRow>
    </Box>
  );
}

/**
 * What a field shows while you are IN it is what you typed, not what the
 * app made of it. A caller that clamps or snaps on every keystroke turned
 * "3" into 5 under the cursor and "" into 60, so a minimum could never be
 * typed past (every number and text field lets an
 * invalid value stand until you leave it, then fixes it). The draft lives
 * from the first keystroke to blur or Enter, and the field then shows the
 * value the caller settled on. `deferred` reports only on leaving — for a
 * number that acts at once on something outside the app (a port).
 */
export function useTypedDraft(shown: string, report: (raw: string) => void, deferred = false) {
  // DEFERRED, the draft is remembered WITH the value it edits: a value
  // changed underneath (a reset, another field, an autosave landing) makes
  // the draft stale, and it falls away rather than being re-reported on blur
  // — which would undo the write that replaced it (a reset put the port
  // back, the stale "425" then committed over it).
  // LIVE, every keystroke is reported and the caller's clamp changes the
  // value under the draft at once — so the draft stands until the field is
  // left, whatever the value did (emptying a field
  // put its default straight back, so a count could never be retyped).
  const [draft, setDraft] = useState<{ of: string; text: string } | null>(null);
  /** Focus came this instant: the next mouse-up is the focusing click's. */
  const enteredRef = useRef(false);
  const pending = draft != null && (!deferred || draft.of === shown) ? draft.text : null;
  const leave = () => {
    if (deferred && pending != null && pending !== shown) report(pending);
    setDraft(null);
  };
  return {
    value: pending ?? shown,
    onChange: (e: ReactChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      enteredRef.current = false;
      setDraft({ of: shown, text: e.target.value });
      if (!deferred) report(e.target.value);
    },
    onBlur: leave,
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key === "Enter") leave();
    },
    // A NUMBER is selected whole on entry, so typing replaces it.
    // The click that focused it would put its caret down on
    // mouse-up and undo the selection, so that one mouse-up is swallowed;
    // a later click places the caret as usual. Text keeps the caret where
    // it was clicked.
    onFocus: (e: ReactFocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      if (!(el instanceof HTMLInputElement) || el.type !== "number") return;
      el.select();
      enteredRef.current = true;
    },
    onMouseUp: (e: ReactMouseEvent<HTMLElement>) => {
      if (!enteredRef.current) return;
      enteredRef.current = false;
      e.preventDefault();
    },
  };
}

/** A whole number of at least 0 from a `NumberField`; blank or junk = null. */
export const intOrNull = (raw: string): number | null => {
  const n = Math.round(Number(raw));
  return raw.trim() === "" || !Number.isFinite(n) ? null : Math.max(0, n);
};
/** A whole number of at least 0 from a `NumberField`; blank or junk = `d`. */
export const intOr = (raw: string, d: number): number => intOrNull(raw) ?? d;

/**
 * A number input, sized to the numbers it holds (`CONTROLS.numberField`).
 *
 * The ONE way to ask for a number in a FieldRow: MUI's text field is
 * `fullWidth` by default and even `fullWidth={false}` left it far wider than
 * a port or a fight count needs, so the unit beside it ("fights", "builds",
 * "quiet seconds") had nowhere to sit and wrapped to its own line — the row
 * cost two lines to say one thing. Sizing lives
 * here, never at a call site.
 */
export function NumberField(props: {
  /** `null` is a value, not a gap: it draws the field EMPTY and shows the
   *  placeholder, for a setting whose "none at all" is a real answer
   *  distinct from zero (a boss that does not cap max-HP damage vs one
   *  that caps it to nothing). Emptying such a field reports `null`. */
  value: number | null;
  onChange: (raw: string) => void;
  /** The unit that reads as part of the value ("fights"), on the same line. */
  unit?: ReactNode;
  /** What the empty field says it means — only for a nullable setting. */
  placeholder?: string;
  /** Greyed and read-only — for a number a neighbouring switch is currently
   *  deciding (the value still SHOWS, so "automatic" can display what it
   *  resolved to rather than going blank). */
  disabled?: boolean;
  /** Report the value when the field is LEFT (blur or Enter) instead of on
   *  every keystroke — for a number whose change acts at once on something
   *  outside the app (a port the feed rebinds to), where "425" on the way
   *  to "42590" must never be acted on. */
  commitOnBlur?: boolean;
  /** The lowest value the field offers: its spinner stops there. A typed
   *  value below it is the caller's to refuse. */
  min?: number;
  /** Room for more than five digits — a power cap, an HP. */
  wide?: boolean;
}) {
  const field = useTypedDraft(
    String(props.value ?? ""),
    props.onChange,
    props.commitOnBlur === true,
  );
  const lock = useEditLock();
  const disabled = props.disabled || lock != null;
  const input = (
    <TextField
      type="number"
      fullWidth={false}
      disabled={disabled}
      placeholder={props.placeholder}
      {...field}
      sx={{ width: props.wide ? CONTROLS.numberField.wide : CONTROLS.numberField.width }}
      slotProps={props.min == null ? undefined : { htmlInput: { min: props.min } }}
    />
  );
  return (
    <>
      <Explainer wrap tip={lock}>
        {input}
      </Explainer>
      {props.unit != null && (
        <Typography variant="body" color={disabled ? "text.disabled" : undefined}>
          {props.unit}
        </Typography>
      )}
    </>
  );
}

/**
 * A FIELD THAT HOLDS A THING instead of a typed number: a team-mate's
 * portrait and a margin in a Min field (F16). It keeps the number field's
 * frame, height and width (`width`), so a field that changes what it holds
 * never moves its row (a press never moves a control). A click opens its
 * menu, where what it holds is changed; `warn` sets a warning mark at its
 * end. The host gives it its hover and spreads its menu props (`bind`).
 */
export function FieldPlate(props: {
  width: number;
  /** Its name for a screen reader: what the field holds. */
  label: string;
  warn?: boolean;
  bind?: object;
  onOpen: (at: MenuAt) => void;
  children: ReactNode;
}) {
  return (
    <ButtonBase
      aria-label={plainName(props.label)}
      aria-haspopup="menu"
      // The warning's state on the DOM, for a spec: the glyph itself carries
      // no name in a release build.
      data-warn={props.warn ? "" : undefined}
      onClick={(e) => props.onOpen(menuUnder(e.currentTarget))}
      onKeyDown={(e) => {
        if (!isMenuKey(e)) return;
        e.preventDefault();
        props.onOpen(menuUnder(e.currentTarget));
      }}
      {...props.bind}
      sx={{
        width: props.width,
        height: CONTROLS.buttonHeight,
        ...ROUNDED,
        border: CONTROLS.hairline,
        borderStyle: "solid",
        borderColor: "divider",
        px: CONTROLS.pad.dense,
        gap: CONTROLS.gap.wrap,
        justifyContent: "flex-end",
        "&:hover": { bgcolor: "action.hover" },
      }}
    >
      {props.children}
      {props.warn && (
        <WarningAmberRounded sx={{ fontSize: CONTROLS.actionGlyph, color: "warning.main" }} />
      )}
    </ButtonBase>
  );
}

/** A labelled value: the name of the thing over the thing itself. The label
 *  is smaller than the value but NOT dimmed — it names the number rather than
 *  commenting on it (same rule as FieldRow). */
export function Fact(props: { label: ReactNode; value: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <MeasuredHover label={shownText(props.label)}>
        {(ref) => (
          <Typography ref={ref} variant="label" noWrap>
            {props.label}
          </Typography>
        )}
      </MeasuredHover>
      <MeasuredHover label={shownText(props.value)}>
        {(ref) => (
          <Typography ref={ref} variant="heading" noWrap>
            {props.value}
          </Typography>
        )}
      </MeasuredHover>
    </Box>
  );
}

// ---- gear iconography -----------------------------------------------------
// Set icons come out of the local pack, by set id (check:seticons guards the
// pack's coverage). Slot symbols: slotArt.ts, keyed by SSOT slot name.

const setIconById = shippedArtById("sets");
// Set 0 is "no set" (`NO_SET` in the optimizer model) — not a game set, but a
// listable one, so it answers to `SetIcon` like any other and no call site
// has to special-case it. The glob above skips the file: it has no id in its
// name, which is exactly why it can never collide with a real set.
const setIcon = (setKindId: number): string | undefined =>
  setKindId === 0 ? (shippedArt("sets").get("no-set") ?? NO_SET_ICON) : setIconById.get(setKindId);

/** True when real art exists for a set (fallback is a bordered id badge). */
export function hasSetIcon(setKindId: number): boolean {
  return setIcon(setKindId) != null;
}

/** A count on an icon's bottom-right corner — the set icon's own badge
 *  (`SetIcon count`), for any icon that carries a multiplicity: the empty
 *  slots of a build wear the same pill as its sets. 1 or less draws none. */
export function CountCorner(props: { count: number; children: ReactNode }) {
  if (props.count <= 1) return <>{props.children}</>;
  return (
    <Box component="span" sx={{ position: "relative", display: "inline-flex", flex: "0 0 auto" }}>
      {props.children}
      <Box
        component="span"
        sx={{
          position: "absolute",
          right: 0,
          bottom: 0,
          // A SMALL overhang: enough that the pill reads as attached to
          // the corner rather than painted inside it, but not so much that
          // it crowds the next icon in the row.
          transform: "translate(20%, 20%)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minWidth: CONTROLS.setCount.size,
          height: CONTROLS.setCount.size,
          px: CONTROLS.setCount.pad,
          borderRadius: CONTROLS.setCount.radius,
          // Its own ground and ring: the badge sits ON art of any colour,
          // so it cannot borrow the row background to stay readable. Solid
          // and high-contrast, not a tinted chip — a set icon can be pale
          // gold or near-black, and the count has to survive both.
          bgcolor: "background.default",
          border: 1,
          borderColor: "divider",
          color: "text.primary",
          fontWeight: 600,
          fontSize: CONTROLS.setCount.font,
          lineHeight: 1,
          ...TABULAR,
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        {props.count}
      </Box>
    </Box>
  );
}

/** Gear-set icon; `label` is ALT/aria text only — never a native `title`
 *  (those are reserved for unrolling ellipsed text). Callers that need a
 *  hover name wrap this in `IconLabel`. */
export function SetIcon(props: {
  setKindId: number;
  label?: string;
  size?: number;
  /** How many pieces of this set the build fields. Drawn as a badge on the
   *  icon's bottom-right corner rather than as a number beside it:
   *  the count belongs TO the set, and a row of self-contained
   *  icons reads as a row of sets instead of icons with stray numbers between
   *  them. 1 or omitted draws nothing — "×1" is noise. */
  count?: number;
}) {
  const size = props.size ?? CONTROLS.gearIcon.set;
  const src = setIcon(props.setKindId);
  /** The corner badge, or nothing. Wraps whichever icon branch was drawn. */
  const withCount = (icon: ReactNode) =>
    props.count == null ? icon : <CountCorner count={props.count}>{icon}</CountCorner>;
  if (!src) {
    return withCount(
      <Box
        component="span"
        role="img"
        aria-label={plainName(props.label)}
        sx={{
          width: size,
          height: size,
          flex: "0 0 auto",
          display: "inline-grid",
          placeItems: "center",
          borderRadius: CONTROLS.microRadius,
          border: 1,
          borderColor: "divider",
          fontSize: CONTROLS.microFont,
          color: "text.secondary",
          lineHeight: 1,
          userSelect: "none",
        }}
      >
        {props.setKindId}
      </Box>,
    );
  }
  return withCount(
    <Box
      component="img"
      src={src}
      alt={props.label ?? ""}
      draggable={false}
      sx={(theme) => ({
        width: size,
        height: size,
        flex: "0 0 auto",
        borderRadius: CONTROLS.microRadius,
        objectFit: "contain",
        userSelect: "none",
        // The no-set marker is SFC's spider sprite, white-on-transparent:
        // it needs inverting to stay visible on a light background (SFC
        // does the same). The real set art is full-colour and must not be
        // touched.
        ...(props.setKindId === 0 ? theme.applyStyles("light", { filter: "invert(1)" }) : {}),
      })}
    />,
  );
}

/**
 * The "no set" marker — a piece belonging to no set at all: a symbol of our
 * own, or the pack's `sets/no-set.webp` (SFC marks it with its spider; no game
 * file, so `npm run art:sync` never writes it).
 *
 * Sugar for `SetIcon` at id 0 — which answers for it like any other set, so
 * a surface walking `SET_INFOS` needs no special case at all. Use this only
 * where the no-set case is named explicitly in the code.
 */
export function NoSetIcon(props: { label?: string; size?: number }) {
  return <SetIcon setKindId={0} label={props.label} size={props.size} />;
}

/** Slot glyph (theme-tinted via currentColor), keyed by SSOT slot name. */
export function SlotIcon(props: { name: string; size?: number }) {
  const size = props.size ?? CONTROLS.gearIcon.slot;
  const art = SLOT_ART[props.name];
  if (!art) return <IconPlaceholder glyph={props.name.slice(0, 1)} size={size} />;
  return (
    <svg
      width={size}
      height={size}
      viewBox={art.viewBox}
      aria-hidden
      style={{ flexShrink: 0, verticalAlign: "middle" }}
    >
      <path fill="currentColor" d={art.path} />
    </svg>
  );
}

// ---- placeholder iconography ----------------------------------------------
// Real in-game sprites need an asset pipeline (extract by id); until then a
// glyph keyed off the resource name gives each tile an identity. Swapping to
// real art later is a change to `resourceGlyph` + <IconPlaceholder>, nowhere
// else.

/** A neutral, theme-styled icon slot holding a placeholder glyph. */
export function IconPlaceholder(props: { glyph: string; size?: number }) {
  const size = props.size ?? 30;
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flex: "0 0 auto",
        // Small radius: at chip sizes the theme radius is a circle, and the
        // placeholder must read as the same shape as the art it stands in for.
        borderRadius: CONTROLS.microRadius,
        bgcolor: "action.hover",
        display: "grid",
        placeItems: "center",
        fontSize: size * 0.5,
        lineHeight: 1,
        userSelect: "none",
      }}
    >
      {props.glyph}
    </Box>
  );
}

/** Placeholder glyph for a resource, by name. */
export function resourceGlyph(name: string): string {
  const n = name.toLowerCase();
  if (n === "energy") return "⚡"; // ⚡
  if (n === "silver") return "🪙"; // 🪙
  if (n.includes("gem")) return "💎"; // 💎
  if (n.includes("token")) return "⚔️"; // ⚔️
  if (n.includes("key")) return "🔑"; // 🔑
  if (n.includes("ticket")) return "🎟️"; // 🎟️
  if (n.includes("medal")) return "🏅"; // 🏅
  if (n.includes("shard")) return "🔮"; // 🔮
  if (n.includes("point")) return "⭐"; // ⭐
  return "◆"; // ◆
}

/** A resource's display label: the game's own name for the id, or for a
 *  picker sprite every resource drawn with it shares (`FractionWarKey`, the
 *  sixteen crypt keys' "Crypt Keys"); else the id spaced out —
 *  "AllianceHydraKeys" → "Alliance Hydra Keys". */
export function resourceLabel(name: string): string {
  const shared = new Set(resourcesOfSprite(name).map((id) => RESOURCE_ICONS[id]?.name));
  const [one] = shared;
  if (shared.size === 1 && one) return one;
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Za-z])(\d)/g, "$1 $2");
}

/** One decimal, cut, never rounded: 0.99 keys is not a key yet, and must
 *  not read "1.0". */
function oneDecimal(v: number): string {
  return (Math.trunc(v * 10) / 10).toLocaleString(numberLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** A resource's figure. One filling up toward its
 *  `cap` keeps one decimal below it, even when whole ("9.0" tokens), so the
 *  next one's progress shows; at the cap it is whole ("10", never "10.0").
 *  Another fraction under 100 keeps one decimal too; a million and up reads
 *  short ("120.2M"); the rest are whole units, CUT like every other figure
 *  here — 130.6 energy is not 131 yet. `short` writes those the battle
 *  screens' short way too ("50.0k", the nav rail's narrow cells) instead of
 *  in full ("50,000", Home's tiles). */
export function fmtResourceValue(v: number, cap?: number, short = false): string {
  // The battle screens' short form (`fmtNum`: "91.7M", "16.8B") — one way
  // to write a big figure across the app, not the locale's "91,7 Mio.".
  if (Math.abs(v) >= 1_000_000) return fmtNum(v);
  if ((cap != null && v < cap) || (!Number.isInteger(v) && Math.abs(v) < 100)) return oneDecimal(v);
  const whole = Math.trunc(v);
  return short ? fmtNum(whole) : whole.toLocaleString(numberLocale());
}

/** The tile grid every resource row uses — one column rule, so rows line up. */
export const RESOURCE_TILE_GRID = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))",
  gap: CONTROLS.gap.toolbar,
} as const;

/**
 * A resource: icon + name + formatted value, tooltip = usage. Pass `icon`
 * (usually a GameIcon with the real in-game art) — the glyph placeholder is
 * only the no-icon fallback.
 */
export function ResourceTile(props: {
  name: string;
  /** A count, or a value already worded ("2 of 2"). */
  value: number | string;
  /** The name to show — the game's own where it has one; else the key,
   *  spaced out. */
  label?: string;
  hint?: ReactNode;
  icon?: ReactNode;
  /** The cap it fills up to (`useFillingCap`): one decimal below it. */
  cap?: number;
}) {
  // Icon-only: the tile shows art + number; the
  // resource's NAME (and what it's for) lives on the hover plate.
  // A phone's tile is a quarter of the line — a big count goes
  // short ("21.8k"), and its hover (a tap on touch) gives it exactly.
  const { phone } = useWindowShape();
  const name = props.label ?? resourceLabel(props.name);
  const shown =
    typeof props.value === "number" ? fmtResourceValue(props.value, props.cap, phone) : props.value;
  const exact =
    typeof props.value === "number" ? fmtResourceValue(props.value, props.cap) : props.value;
  return (
    <IconLabel label={shown === exact ? name : `${name} · ${exact}`} detail={props.hint}>
      <Stack direction="row" spacing={phone ? 0.5 : 1} sx={{ alignItems: "center", minWidth: 0 }}>
        {props.icon ?? <IconPlaceholder glyph={resourceGlyph(props.name)} />}
        <Typography variant="heading" noWrap sx={TABULAR}>
          {shown}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

// ---------------------------------------------------------------------------
// Window-wide overlays — what a dropped file paints while it is over the
// window, and what it says afterwards. Both live HERE rather than at the call
// site because they are look, and the skin owns the look.
// ---------------------------------------------------------------------------

/**
 * The full-window hint shown while a file is dragged over the app.
 *
 * Never a click target: the drop itself is handled by the window, and an
 * overlay that swallowed pointer events would block the UI underneath for as
 * long as a drag hovered.
 */
export function DropOverlay({ label }: { label: string }) {
  return (
    <Box
      data-testid="drop-overlay"
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: (t) => t.zIndex.tooltip + 1,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        bgcolor: "action.hover",
        border: CONTROLS.focusRing,
        borderStyle: "dashed",
        borderColor: "primary.main",
      }}
    >
      <Typography variant="body">{label}</Typography>
    </Box>
  );
}

/**
 * What a window-wide action had to say, floated over the bottom of the app —
 * the answer to a gesture that has no card of its own to report into.
 */
export function FloatingNote(props: { text: string; tone: "ok" | "error" }) {
  const bad = props.tone === "error";
  return (
    <Box
      data-testid="drop-result"
      role="status"
      sx={{
        position: "fixed",
        bottom: CONTROLS.gap.toolbar,
        left: CONTROLS.center,
        transform: "translateX(-50%)",
        zIndex: (t) => t.zIndex.snackbar,
        px: CONTROLS.gap.toolbar,
        py: CONTROLS.gap.wrap,
        borderRadius: CONTROLS.badgeRadius,
        bgcolor: bad ? "error.main" : "success.main",
        color: bad ? "error.contrastText" : "success.contrastText",
      }}
    >
      {/* The note's own colour holds on its tinted ground: a name is only bolder. */}
      <Typography variant="body">{nameMarks(props.text, { fontWeight: 600 })}</Typography>
    </Box>
  );
}

/** The keys that open the focused row's menu — the keyboard's right-click:
 *  the Menu key, or Shift+F10 (the Windows convention the champion table
 *  and the gear grid already answer). */
export function isMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
}

/** Where a menu opened from `el` (not from a pointer) stands: under its
 *  left edge, as a menu hung off a button does. */
export function menuUnder(el: Element): MenuAt {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.bottom, from: el };
}

/** The keys a row of a team's board answers (a skill priority, its line, a
 *  rule): Ctrl+C, X and V, the menu key, Alt+Up and Down, Delete, and Enter
 *  and Tab where it has them. True for a key of its own, whose default is
 *  then prevented. A chip or a field inside the row keeps its keys; a locked
 *  team's row only copies and opens its menu. */
export function boardRowKey(
  e: React.KeyboardEvent,
  row: {
    locked: boolean;
    copy: () => void;
    menu: (at: MenuAt) => void;
    cut: () => void;
    paste: () => void;
    move: (dir: -1 | 1) => void;
    remove: () => void;
    enter?: () => void;
    tab?: (back: boolean) => void;
  },
): boolean {
  if (e.target !== e.currentTarget) return false;
  const ctrl = e.ctrlKey ? e.key.toLowerCase() : null;
  if (ctrl === "c") row.copy();
  else if (isMenuKey(e)) row.menu(menuUnder(e.currentTarget));
  else if (row.locked) return false;
  else if (ctrl === "x") row.cut();
  else if (ctrl === "v") row.paste();
  else if (e.key === "Enter" && row.enter) row.enter();
  else if (e.key === "Tab" && row.tab) row.tab(e.shiftKey);
  else if (e.altKey && e.key === "ArrowUp") row.move(-1);
  else if (e.altKey && e.key === "ArrowDown") row.move(1);
  else if (e.key === "Delete") row.remove();
  else return false;
  e.preventDefault();
  return true;
}

/** Where a menu stands, and the element it was opened from — the thing with
 *  the menu, or something inside it (its ⋯). `RowMenu` reads `from` to ring
 *  its thing and to name the thing around it. */
export type MenuAt = { x: number; y: number; from?: Element | null };

/**
 * What a thing with a menu spreads on its element
 * ("one row, one menu"): its menu's title, which the hover outline and the
 * menus of the things inside it read, and the right-click that opens its
 * menu at the pointer. The ⋯ (`MoreButton`) and the Menu key (`isMenuKey`)
 * open the same menu; nothing else a right-click on it may mean.
 *
 * `heading`: a heading whose ⋯ always shows (the team's name, a group head)
 * gets no hover outline — the ⋯ already says it has a menu.
 */
export function rowMenuProps(
  title: string,
  open: (at: MenuAt) => void,
  { heading = false }: { heading?: boolean } = {},
) {
  return {
    [ROW_MENU_ATTR]: title,
    ...(heading ? { [ROW_MENU_HEADING_ATTR]: "" } : {}),
    onContextMenu: (e: ReactMouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      open({ x: e.clientX, y: e.clientY, from: e.currentTarget });
    },
  };
}

/** The thing with a menu that `from` stands in, and the one around that. */
function menuOwners(from: Element | null | undefined) {
  const own = from?.closest(`[${ROW_MENU_ATTR}]`) ?? null;
  const parent = own?.parentElement?.closest(`[${ROW_MENU_ATTR}]`) ?? null;
  return { own, parent, parentTitle: parent?.getAttribute(ROW_MENU_ATTR) ?? null };
}

/** The clipboard's block of a row menu. A paste is LIST paste (above or
 *  below this one), ONTO paste (a line onto a skill priority, under its own lines), or
 *  nothing the clipboard holds lands here — `why` then says what would. */
export type RowClip = {
  cut: () => void;
  copy: () => void;
  paste:
    | { above: () => void; below: () => void }
    | { onto: () => void; label: string; detail?: string }
    | { why: string };
  /** One more of this, right below it, the clipboard untouched. */
  duplicate?: () => void;
};

/**
 * THE menu of a thing ("one row, one menu"): every
 * skill priority, line, condition, rule, team, routine and leg opens this one shape,
 * so a reader learns it once. Top to bottom, always in this order:
 *
 *  - a header naming what it acts on ("CAST skill priority 3 · Mithrala") and what
 *    holds that ("In IF skill priority 2") — the thing itself wears a ring meanwhile;
 *  - `add` · `change` · `arrange` — the thing's own verbs, a divider each;
 *  - the clipboard: Cut, Copy, Paste above, Paste below, Duplicate;
 *  - on/off, as the thing's switch says it;
 *  - Delete, in red;
 *  - the menu of the thing around it, one click away.
 *
 * A section the thing never has is absent; a verb that cannot act right now
 * is dimmed and its detail line says why. Every row closes the menu itself.
 */
export function RowMenu(props: {
  at: MenuAt | null;
  onClose: () => void;
  /** What the thing is: its kind and number, "CAST skill priority 3".
   *  Left out, the menu has no header line. */
  heading?: ReactNode;
  /** Its name beside that, where it has one. */
  name?: ReactNode;
  /** What the thing DOES — its Go and Do verbs (a team's Play, Optimize,
   *  Queue): first, so the menu leads with what its buttons do. */
  act?: ReactNode[];
  add?: ReactNode[];
  change?: ReactNode[];
  arrange?: ReactNode[];
  clip?: RowClip;
  /** Copies a picture of the thing to the clipboard, beside the clipboard
   *  block: `label` names what it pictures ("Copy a picture of this battle"). */
  picture?: { label: string; run: () => void };
  /** On/off, as the thing's switch says it. `all` = its siblings take this
   *  one's new state too — the switch's Ctrl-click, offered here. */
  onOff?: { off: boolean; label: string; run: () => void; all?: () => void };
  del?: {
    label: string;
    run: () => void;
    disabled?: boolean;
    /** No Delete-key hint: nothing handles the key. */ noKey?: boolean;
  };
  /** Why this menu may open with ONE row: its other rows are hidden by
   *  state (none of them applies now). A menu that can only ever hold one
   *  row is not a menu — that verb is a visible button (`docs/ui-rules.md`,
   *  "One entry is not a menu"). */
  oneRow?: string;
}) {
  const t = useT();
  const { at, onClose } = props;
  const { own, parent, parentTitle } = menuOwners(at?.from);
  // The ring: set on the DOM rather than through the host's state, so every
  // thing with a menu wears it without asking.
  useEffect(() => {
    if (!own) return;
    own.setAttribute(MENU_OPEN_ATTR, "");
    return () => own.removeAttribute(MENU_OPEN_ATTR);
  }, [own]);
  const pick = (f: () => void) => () => {
    onClose();
    f();
  };
  const rows: ReactNode[] = [];
  const section = (key: string, items: ReactNode[] | undefined) => {
    if (!items?.length) return;
    rows.push(<Divider key={`${key}-rule`} />, ...items);
  };
  section("act", props.act);
  section("add", props.add);
  section("change", props.change);
  section("arrange", props.arrange);
  const clip = props.clip;
  if (clip) {
    const paste = clip.paste;
    section("clip", [
      <MenuRow
        key="cut"
        icon={<MenuIcon of="cut" />}
        label={t("common.cut")}
        trailing={<MenuHint>{t("menu.key.cut")}</MenuHint>}
        onClick={pick(clip.cut)}
      />,
      <MenuRow
        key="copy"
        icon={<MenuIcon of="copy" />}
        label={t("common.copy")}
        reads
        trailing={<MenuHint>{t("menu.key.copy")}</MenuHint>}
        onClick={pick(clip.copy)}
      />,
      ...("onto" in paste
        ? [
            <MenuRow
              key="onto"
              icon={<MenuIcon of="paste" />}
              label={paste.label}
              detail={paste.detail}
              trailing={<MenuHint>{t("menu.key.paste")}</MenuHint>}
              onClick={pick(paste.onto)}
            />,
          ]
        : [
            <MenuRow
              key="above"
              icon={<MenuIcon of="pasteAbove" />}
              label={t("clip.pasteAbove")}
              detail={"why" in paste ? paste.why : undefined}
              disabled={"why" in paste}
              onClick={"above" in paste ? pick(paste.above) : undefined}
            />,
            <MenuRow
              key="below"
              icon={<MenuIcon of="pasteBelow" />}
              label={t("clip.pasteBelow")}
              // Each dead paste says why: a reader reads the row they aimed at.
              detail={"why" in paste ? paste.why : undefined}
              disabled={"why" in paste}
              trailing={<MenuHint>{t("menu.key.paste")}</MenuHint>}
              onClick={"below" in paste ? pick(paste.below) : undefined}
            />,
          ]),
      ...(clip.duplicate
        ? [
            <MenuRow
              key="dup"
              icon={<MenuIcon of="duplicate" />}
              label={t("common.duplicate")}
              onClick={pick(clip.duplicate)}
            />,
          ]
        : []),
    ]);
  }
  const picture = props.picture;
  if (picture)
    section("picture", [
      <MenuRow
        key="picture"
        icon={<MenuIcon of="copyPicture" />}
        label={picture.label}
        reads
        onClick={pick(picture.run)}
      />,
    ]);
  const onOff = props.onOff;
  if (onOff) {
    const all = onOff.all;
    section("onOff", [
      <MenuRow
        key="onOff"
        icon={<MenuIcon of={onOff.off ? "turnOn" : "turnOff"} />}
        label={onOff.label}
        onClick={pick(onOff.run)}
      />,
      ...(all
        ? [
            <MenuRow
              key="onOffAll"
              icon={<MenuIcon of={onOff.off ? "allOn" : "allOff"} />}
              label={t(onOff.off ? "menu.onAll" : "menu.offAll")}
              trailing={<MenuHint>{t("gesture.ctrlClick")}</MenuHint>}
              onClick={pick(all)}
            />,
          ]
        : []),
    ]);
  }
  const del = props.del;
  if (del)
    section("del", [
      <MenuRow
        key="del"
        icon={<MenuIcon of="delete" />}
        label={del.label}
        destructive
        disabled={del.disabled}
        trailing={del.noKey ? undefined : <MenuHint>{t("menu.key.delete")}</MenuHint>}
        onClick={pick(del.run)}
      />,
    ]);
  if (parent && parentTitle && at) {
    // The menu of the thing around this one, where this one stands: the
    // menu is replaced, not stacked. Its own right-click opens it, so it
    // is the same menu, with its own ring.
    const openParent = () => {
      onClose();
      setTimeout(() =>
        parent.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: at.x,
            clientY: at.y,
          }),
        ),
      );
    };
    section("parent", [
      <MenuRow
        key="parent"
        icon={<MenuIcon of="parentMenu" />}
        label={t("menu.parent", { name: markName(parentTitle) })}
        reads
        onClick={openParent}
      />,
    ]);
  }
  // The header's own rule is the first section's: drop that one.
  // `void`: the rows are nodes, and a node's type includes a promise.
  void rows.shift();
  const list = useOneEntryGuard(
    at != null,
    props.oneRow,
    shownText(props.heading) || parentTitle || "",
  );
  return (
    <Menu
      open={at != null}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={at ? { left: at.x, top: at.y } : undefined}
      slotProps={{ list: { ref: list } }}
    >
      {props.heading || parentTitle ? (
        <MenuHeader heading={props.heading} name={props.name} within={parentTitle} />
      ) : null}
      {props.heading || parentTitle ? <Divider /> : null}
      {rows}
    </Menu>
  );
}

/** A menu's first line: what it acts on, and what holds that. Not an item —
 *  the keyboard walks past it. */
function MenuHeader(props: { heading: ReactNode; name?: ReactNode; within?: string | null }) {
  const t = useT();
  return (
    <Stack
      data-menu-header
      sx={{
        px: CONTROLS.pad.roomy,
        pt: CONTROLS.pad.tight,
        pb: CONTROLS.pad.dense,
        maxWidth: CONTROLS.tipMaxW,
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: "baseline", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
      >
        <MeasuredHover label={shownText(props.heading)}>
          {(ref) => (
            <Typography ref={ref} variant="caps" noWrap sx={{ flex: "none" }}>
              {props.heading}
            </Typography>
          )}
        </MeasuredHover>
        {props.name != null && (
          <MeasuredHover label={shownText(props.name)}>
            {(ref) => (
              <Typography ref={ref} variant="body" noWrap>
                {props.name}
              </Typography>
            )}
          </MeasuredHover>
        )}
      </Stack>
      {props.within && (
        <TruncatedText variant="hint" text={t("menu.within", { name: markName(props.within) })} />
      )}
    </Stack>
  );
}

/** One row of a control's own menu (`useControlMenus`). */
export type ControlMenuRow = {
  label: string;
  /** The glyph its verb wears elsewhere, or `PickMark` for a value. */
  icon: ReactNode;
  detail?: string;
  /** The key or click that does it without the menu ("Ctrl-click"). */
  hint?: string;
  /** The control already stands this way: the row is lit. */
  selected?: boolean;
  destructive?: boolean;
  /** It only changes the view (a fold, a face shown): live under an
   *  `EditLock`, like `MenuRow.reads`. */
  reads?: boolean;
  /** Why the row cannot act now: it stands dimmed with this reason. */
  dead?: string;
  /** It starts a new group: a line above it. */
  group?: boolean;
  run: () => void;
};

/**
 * The menus of CONTROLS — a switch, a pill, a tick, a heading that has
 * siblings of its own kind. A control's right-click opens one of these
 * rather than doing something unseen: the click's
 * own verb, the verb for all of them (`allRows`), or the control's second
 * verb (ban, NOT, clear). One menu serves a whole list of controls: spread
 * `bind(title, rows)` on each and render `menu` once.
 */
export function useControlMenus() {
  const [open, setOpen] = useState<{
    at: MenuAt;
    title: string;
    rows: ControlMenuRow[];
    oneRow?: string;
  } | null>(null);
  const close = () => setOpen(null);
  const menu = (
    <RowMenu
      at={open?.at ?? null}
      onClose={close}
      heading={open?.title}
      oneRow={open?.oneRow}
      change={open?.rows.flatMap((r) => [
        ...(r.group ? [<Divider key={`${r.label}:line`} />] : []),
        <MenuRow
          key={r.label}
          icon={r.icon}
          label={r.label}
          detail={r.dead ?? r.detail}
          disabled={r.dead != null}
          destructive={r.destructive}
          selected={r.selected}
          reads={r.reads}
          trailing={r.hint ? <MenuHint>{r.hint}</MenuHint> : undefined}
          onClick={() => {
            close();
            r.run();
          }}
        />,
      ])}
    />
  );
  /** `oneRow`: why these rows may come down to one (RowMenu's `oneRow`). */
  const bind = (title: string, rows: ControlMenuRow[], oneRow?: string) =>
    rowMenuProps(title, (at) => setOpen({ at, title, rows, oneRow }));
  return { bind, menu };
}

/** A list item's Move up and Move down, for a menu's `arrange` section. At
 *  its end of the list a row is dimmed with the reason. `move` also closes the
 *  menu. */
export function moveRows(
  t: TranslateFn,
  opts: {
    first: boolean;
    last: boolean;
    /** Nothing here can move now (a locked team, a routine being played). */
    disabled?: boolean;
    /** The item also moves by Alt+↑ and Alt+↓: the rows say so. */
    keys?: boolean;
    move: (by: -1 | 1) => void;
  },
): ReactNode[] {
  return [
    <MenuRow
      key="up"
      icon={<MenuIcon of="moveUp" />}
      label={t("common.moveUp")}
      detail={opts.first ? t("common.moveUpFirst") : undefined}
      disabled={opts.disabled || opts.first}
      trailing={opts.keys ? <MenuHint>{t("common.moveUpKey")}</MenuHint> : undefined}
      onClick={() => opts.move(-1)}
    />,
    <MenuRow
      key="down"
      icon={<MenuIcon of="moveDown" />}
      label={t("common.moveDown")}
      detail={opts.last ? t("common.moveDownLast") : undefined}
      disabled={opts.disabled || opts.last}
      trailing={opts.keys ? <MenuHint>{t("common.moveDownKey")}</MenuHint> : undefined}
      onClick={() => opts.move(1)}
    />,
  ];
}

/** The one gesture for "all of them" as a control's menu: "This one" and
 *  "All of them". Ctrl/⌘-click does the second at once, as the control's
 *  hover says (`gesture.doAll`). */
export function allRows(t: TranslateFn, run: (all: boolean) => void): ControlMenuRow[] {
  return [
    {
      label: t("gesture.thisOne"),
      icon: <MenuIcon of="thisOne" />,
      hint: t("gesture.click"),
      run: () => run(false),
    },
    {
      label: t("gesture.allOfThem"),
      icon: <MenuIcon of="allOfThem" />,
      hint: t("gesture.ctrlClick"),
      run: () => run(true),
    },
  ];
}

/** One control with siblings: its "This one / All of them" menu. */
export function useAllMenu(title: string, run: (all: boolean) => void) {
  const t = useT();
  const m = useControlMenus();
  return { bind: m.bind(title, allRows(t, run)), menu: m.menu };
}

/**
 * THE "⋯" of a row whose right-click opens a menu:
 * the same menu, where it can be seen. It opens under itself; right-click
 * still opens it at the pointer. The HOST reserves its box and reveals it
 * with the row's hover or focus (`ROW_REVEAL_CLASS`), so a row never shifts. A
 * CONTROL's small menu (`useControlMenus`) gets none: its right-click is
 * enough, and a ⋯ beside every switch would double the row.
 */
export function MoreButton({ onOpen }: { onOpen: (at: MenuAt) => void }) {
  const t = useT();
  return (
    <IconLabel label={t("common.more")} detail={t("common.moreDetail")}>
      <IconButton
        aria-label={t("common.more")}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          onOpen(menuUnder(e.currentTarget));
        }}
      >
        <MoreHorizRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
      </IconButton>
    </IconLabel>
  );
}

/**
 * A PANEL hung under a control — more than a pick list (the condition
 * palette: search, three columns, a commit press). Escape closes this panel
 * only, as `SettingsPop` does; `label` names it for a screen reader. Null
 * `anchorEl` = closed.
 */
export function AnchoredPanel({
  anchorEl,
  onClose,
  label,
  minWidth,
  maxHeight,
  children,
}: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  label: string;
  /** At least this wide (a `CONTROLS` width). */
  minWidth?: number;
  /** At most this tall: the panel scrolls inside (a `CONTROLS` height). */
  maxHeight?: number;
  children: ReactNode;
}) {
  return (
    <Popover
      open={anchorEl != null}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      slotProps={{
        paper: {
          role: "dialog",
          "aria-label": label,
          sx: { minWidth, maxHeight, ...(maxHeight != null && { overflowY: "auto" }) },
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            onClose();
          },
        },
      }}
    >
      {children}
    </Popover>
  );
}

/**
 * A ROW'S OWN SETTINGS behind one glyph (each crypt's
 * "Find better skill casts"): a framed ⚙ that opens a small panel under it.
 * For a row too tight for the fields themselves. Dead in place, never
 * removed, so the row holds still when it does not apply (`MaybeIconLabel`
 * explains why); `label` names the glyph on the hover and the panel for a screen reader.
 */
export function SettingsPop({
  label,
  detail,
  disabled,
  children,
}: {
  label: string;
  detail?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <MaybeIconLabel label={label} detail={detail}>
        <IconButton
          aria-label={plainName(label)}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={(e) => setAnchor(e.currentTarget)}
        >
          <TuneRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </MaybeIconLabel>
      <Popover
        open={anchor != null && !disabled}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": label,
            // Escape closes this panel ONLY: let through, it also reached the
            // dialog the row sits in and closed the whole step.
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              setAnchor(null);
            },
          },
        }}
      >
        {/* No title: the fields name themselves, and the panel is named
            for a screen reader by its `aria-label`. */}
        <Stack spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.gap.section }}>
          {children}
        </Stack>
      </Popover>
    </>
  );
}

/** One column of a stat table (the Arena page's record book and a battle's
 *  team tables): its header, what it counts, how it sorts. */
export type StatCol<R> = {
  id: string;
  label: ReactNode;
  /** What the column counts: the header's hover. */
  tip?: ReactNode;
  /** The value a click on the header sorts by. Absent, the header stays put. */
  sort?: (r: R) => number | string | null;
};

/** A stat table's sort: a click on a header sorts by
 *  it, numbers biggest first and names A to Z, a second click turns it
 *  round. A row with no value goes last either way. Nothing clicked, the
 *  rows keep the order they came in. */
export function useStatSort<R>(rows: readonly R[], cols: readonly StatCol<R>[]) {
  const [by, setBy] = useState<{ id: string; asc: boolean } | null>(null);
  const firstAsc = (c: StatCol<R>) => rows.some((r) => typeof c.sort?.(r) === "string");
  const of = by && cols.find((c) => c.id === by.id)?.sort;
  const sorted = of
    ? [...rows].sort((a, z) => {
        const x = of(a);
        const y = of(z);
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
        const d = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
        return by.asc ? d : -d;
      })
    : rows;
  /** The column's header: its label, its hover, and its sort where it has one. */
  const head = (
    c: StatCol<R>,
    o: { num?: boolean; variant?: "label" | "hint"; wrap?: boolean } = {},
  ) => {
    const text = (
      <Typography component="span" variant={o.variant ?? "label"}>
        {c.label}
      </Typography>
    );
    const active = by?.id === c.id;
    const body = c.sort ? (
      <TableSortLabel
        active={active}
        // An inactive column shows the direction its first click sorts in.
        direction={(active ? by.asc : firstAsc(c)) ? "asc" : "desc"}
        onClick={() => setBy(active ? { id: c.id, asc: !by.asc } : { id: c.id, asc: firstAsc(c) })}
        // The arrow on the far side of a number, so the label stays over it;
        // a wrapping header stands at its cell's end.
        sx={{
          ...(o.num && { flexDirection: "row-reverse" }),
          ...(o.wrap && o.num && { ml: "auto" }),
        }}
      >
        {text}
      </TableSortLabel>
    ) : (
      text
    );
    return (
      <Box
        key={c.id}
        sx={{
          display: "flex",
          justifyContent: o.num ? "flex-end" : "flex-start",
          minWidth: 0,
          // `wrap`: a header that breaks at its spaces and holds its longest
          // word, bottom-aligned over its figures — in a narrow table a
          // header that may shrink to nothing ran into the next one ("Debuffs landed"
          // over "Resisted").
          ...(o.wrap && {
            minWidth: "min-content",
            whiteSpace: "normal",
            textAlign: o.num ? "right" : "left",
            alignSelf: "end",
          }),
        }}
      >
        {c.tip ? (
          // A wrapping header's hover spans its cell: an anchor sized to the
          // words on one line would keep them from breaking.
          <IconLabel label={c.label} detail={c.tip} fullWidth={o.wrap}>
            {body}
          </IconLabel>
        ) : (
          body
        )}
      </Box>
    );
  };
  return { sorted, head };
}

/**
 * Whether a page may be shown yet, where its layout depends on a read of the
 * LIVE GAME: true once `ready`, or after `CONTROLS.pageWaitMs` (the game may be
 * busy with a battle), and true from then on, so a page once shown never goes
 * back to its spinner. The wait counts from `asked`: from the moment the
 * reads are sent, not while the page still waits for the account they need.
 */
export function useLaidOut(ready: boolean, asked = true): boolean {
  const [open, setOpen] = useState(ready);
  if (ready && !open) setOpen(true);
  useEffect(() => {
    if (!asked) return;
    const id = setTimeout(() => setOpen(true), CONTROLS.pageWaitMs);
    return () => clearTimeout(id);
  }, [asked]);
  return open || ready;
}

/** A page still reading what it shows: blank at
 *  first — a fast read paints straight into the finished page — then a
 *  spinner in the middle, with what is being read under it. Never an empty
 *  state ("No routine yet") for data that has not arrived. */
export function PageLoading({ label }: { label?: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), CONTROLS.pageLoadingDelayMs);
    return () => clearTimeout(id);
  }, []);
  return (
    <Stack
      role="status"
      aria-busy
      spacing={CONTROLS.gap.wrap}
      sx={{ height: "100%", alignItems: "center", justifyContent: "center" }}
    >
      {shown && <CircularProgress />}
      {shown && label && <Typography variant="hint">{label}</Typography>}
    </Stack>
  );
}

/** A small plate's look — the paper colour inside a hairline edge — that the
 *  leader's flag and the config note lie on; each adds its own padding. */
const SMALL_PLATE = {
  bgcolor: "background.paper",
  border: `${CONTROLS.hairline}px solid`,
  borderColor: "divider",
  borderRadius: 0.5,
} as const;

/** The plate behind the leader's flag (`LeadFlag`), so it reads on any art (a
 *  cyan flag on a teal portrait vanished): the paper colour, a hairline edge. */
export const LEAD_PLATE = {
  ...SMALL_PLATE,
  p: CONTROLS.pad.tight / 4,
} as const;

/** How far a HUNG leader's flag (`LeadFlag hang`) stands past its host's
 *  corner, in spacing units: half the flag, so it is centred on the corner. */
export const LEAD_HANG = CONTROLS.plans.leadMark / 16;

/** The hung flag's look: no plate of its own, the page colour only hiding
 *  the host's edge where the flag crosses it. */
export const LEAD_HANG_LOOK = { bgcolor: "background.default", borderRadius: 0.5 } as const;

/** Room a scrolling lane leaves so a hung flag is not clipped, given back by
 *  the margins so the lane itself does not move. */
export const LEAD_HANG_ROOM = {
  pl: LEAD_HANG,
  mb: -LEAD_HANG,
  // A shift, not a negative margin: a row Stack's own spacing rule owns its
  // children's left margin and would undo one.
  position: "relative",
  left: (theme: Theme) => theme.spacing(-LEAD_HANG),
} as const;

/** The plate a header confirmation note lies on (the Optimizer's config note),
 *  so it reads over whatever is below it. */
export const CONFIG_NOTE_PLATE = {
  ...SMALL_PLATE,
  px: CONTROLS.pad.tight * 2,
  py: CONTROLS.pad.tight,
} as const;
