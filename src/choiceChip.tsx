// The ONE editable token of the plans page. A sentence ("IF [ally · lowest HP %]
// [HP %] [<] [50]", "swap [slot 2] ⇄ [bench]") is made of these: each chip
// shows its current value, opens one grouped, typeable menu on click, and
// explains what it currently MEANS on hover (the evaluator's value, the unit
// it bound, why a target failed). Select boxes with labels above them were
// what made the old editor read as a form; chips read as a sentence.
//
// Two shapes, one look:
//   • `options`   — a list to pick from (grouped, searchable past 8 entries).
//   • `editor`    — custom popover content (a number, a champion table).
// A chip with neither is read-only and just carries its hover.

import { type ComponentProps, type ReactNode, useMemo, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import MenuItem from "@mui/material/MenuItem";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import DragIndicatorRounded from "@mui/icons-material/DragIndicatorRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import AdsClickRounded from "@mui/icons-material/AdsClickRounded";
import ToggleOnRounded from "@mui/icons-material/ToggleOnRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import {
  CONTROLS,
  DRAG_HANDLE_CLASS,
  FONTS,
  NAMED_COND_COLOR,
  ROW_GLYPHS,
  rowGlyphAttr,
  rowGlyphClass,
  type RowGlyph,
  ROW_MENU_ATTR,
  ROW_REVEAL_CLASS,
  TABULAR,
  TOUCH_KEEP_CLASS,
  TOUCH_MORE_CLASS,
  PALETTE_VAR,
  withAlpha,
} from "./theme";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import { useSessionState } from "./uiSession";
import type { FaceRef } from "./champFacesContext";
import { ChampFace } from "./champFaceParts";
import type { FaceSource } from "./faceCard";
import {
  BinIcon,
  FILTER_FROM,
  FlagTile,
  FRAMED,
  HoverCard,
  IconLabel,
  MeasuredHover,
  MenuHint,
  MenuRow,
  type MenuAt,
  MoreButton,
  RowMenu,
  rowMenuProps,
  Explainer,
  PickMenuHeading,
  PopoutSearch,
  useEditLock,
  useTypedDraft,
  useCutText,
  IconLabelPlate,
  AnchoredPanel,
} from "./components";
import { useFold, useT, type I18nKey } from "./i18n";

/** One option of the choice menu. ONE plate per row:
 *  an option with a hover of its own (why it is dead, what it means) keeps
 *  that one, and while its name is cut the plate leads with the name in full;
 *  an option without one unrolls the name on its own.
 *
 *  `selected` / `disabled` sit on THIS element too, and the rest (the
 *  `autoFocus` / `tabIndex` the menu list hands its active item) is passed
 *  on: `MenuList` reads its direct children's props to pick that item. */
function ChoiceRow({
  o,
  onPick,
  ...item
}: {
  o: Choice;
  onPick: (key: string) => void;
  selected: boolean;
  disabled: boolean;
} & Omit<ComponentProps<typeof MenuItem>, "onClick">) {
  const hover = o.disabled ?? o.tip;
  const name = typeof o.label === "string" ? o.label : "";
  const cut = useCutText();
  return (
    <Explainer
      tip={
        hover != null && cut.cut && name !== "" ? (
          <IconLabelPlate label={name} detail={hover} />
        ) : (
          hover
        )
      }
      placement="right"
      wrap
    >
      {/* menu-icon-allow: a value that draws its own icon. */}
      <MenuItem
        {...item}
        onClick={() => onPick(o.key)}
        sx={
          o.lead == null
            ? { gap: CONTROLS.gap.toolbar }
            : {
                gap: CONTROLS.gap.toolbar,
                flexWrap: "wrap",
                maxWidth: CONTROLS.choiceLeadW,
                whiteSpace: "normal",
              }
        }
      >
        {o.icon}
        <MeasuredHover label={hover == null ? name : ""}>
          {(ref) => (
            <Typography
              ref={hover != null ? cut.measure : ref}
              variant="body"
              sx={{ flex: 1, minWidth: 0 }}
              noWrap
            >
              {o.label}
            </Typography>
          )}
        </MeasuredHover>
        {o.detail != null && <MenuHint>{o.detail}</MenuHint>}
        {/* What it means, under the name and wrapping — never a row as
            wide as its sentence. */}
        {o.lead != null && (
          <Typography variant="hint" sx={{ flexBasis: "100%", color: "text.secondary" }}>
            {o.lead}
          </Typography>
        )}
      </MenuItem>
    </Explainer>
  );
}

export type Choice = {
  key: string;
  label: ReactNode;
  /** Trailing, dimmed note on the row ("count", "min / max"). */
  detail?: ReactNode;
  /** What the option means, as a sentence under its name that wraps; the
   *  row is then at most `CONTROLS.choiceLeadW` wide. */
  lead?: ReactNode;
  /** Rows sharing a group sit under one subheader, in first-seen order.
   *  `{ divider: true }` separates without labelling (trailing action rows
   *  like "New plan…"); distinct `id`s make distinct anonymous sections. */
  group?: string | { divider: true; id?: string };
  icon?: ReactNode;
  /** Shown but not pickable, with the reason on hover. */
  disabled?: string;
  /** Plain text the search box matches against (defaults to `label` when
   *  it is a string). */
  search?: string;
  /** What the row means — a hover on the row itself. */
  tip?: ReactNode;
};

// The threshold is `FILTER_FROM` (components.tsx), not a second constant of
// its own: this file used to declare `SEARCH_FROM = 8` beside it, which is
// exactly the disagreement the shared one exists to prevent.

/** Any glyph that actually renders. Nameless groups are `{ divider: true }`
 *  now; this survives as tolerance for an all-whitespace (or zero-width,
 *  the retired spelling) group NAME, which draws a divider rather than an
 *  empty 48px subheader. */
const VISIBLE_GLYPH = /[^\s\u200B-\u200D\uFEFF]/;

export function ChoiceChip({
  label,
  icon,
  options,
  value,
  onPick,
  editor,
  onOpen,
  tip,
  face,
  tone = "plain",
  mono = false,
  compact = false,
  yields = false,
  steady = false,
  open: openNow,
  ariaLabel,
  dropRef,
  neverFilter = false,
  labelColor,
}: {
  label: ReactNode;
  /** The label's own colour: a stat reads in its stat colour. */
  labelColor?: string;
  icon?: ReactNode;
  options?: Choice[];
  /** Which option is current (highlighted in the menu). */
  value?: string;
  onPick?: (key: string) => void;
  /** Custom popover content; receives `close`. */
  editor?: (close: () => void) => ReactNode;
  /** The press opens a list of the HOST's own, hung off this chip — a
   *  `PickMenu` that already exists elsewhere, rather than a second list of
   *  the same things drawn here. The chip opens nothing itself; `open` says
   *  when the host's list is up. */
  onOpen?: (el: HTMLElement) => void;
  /** What the chip MEANS right now — a HoverCard, so it can carry lines. */
  tip?: ReactNode;
  /** The champion the chip names: the chip is her face (`ChampFace`), and
   *  its tip rides a plate above her card. */
  face?: { champ: FaceRef; name: string; source: FaceSource };
  /** "bad" = the value is illegal here (an unallowed target), "hot" = a
   *  drop would land here (a unit dragged over a subject chip), "named" = a
   *  named condition's line (`NAMED_COND_COLOR`). */
  tone?: "plain" | "bad" | "hot" | "named";
  /** Numbers wear the mono face so "50" and "220,000" line up. */
  mono?: boolean;
  /** A glyph or a number that says it all: no chevron, and the chip never
   *  shrinks — a row of these keeps its width whatever sits beside it. */
  compact?: boolean;
  /** In a one-line row this chip gives way before its neighbours: a long
   *  name ellipses while the chips beside it keep their words. */
  yields?: boolean;
  /** As wide as its widest OPTION, so a pick never resizes it and nothing
   *  beside it moves ("20 turns" → "1500 turns"). */
  steady?: boolean;
  /** Controlled open (the keyboard's Space opens the focused chip). */
  open?: boolean;
  ariaLabel?: string;
  /** Lets a drop zone register this chip as its anchor. */
  dropRef?: (el: HTMLElement | null) => void;
  /** A short list of plain values (a count, a few words): read at a
   *  glance, never filtered however many there are. */
  neverFilter?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  // Under an `EditLock` the chip only shows its value; the hover says why.
  const lock = useEditLock();
  const editable = lock == null && Boolean(options || editor || onOpen);
  const hover =
    lock == null ? (
      tip
    ) : (
      <Stack spacing={CONTROLS.gap.wrap}>
        {tip}
        <Typography variant="hint">{lock}</Typography>
      </Stack>
    );
  // ONE plate: a chip with a hover keeps that one, and
  // while its label is cut the plate leads with the label in full; a chip
  // without one unrolls the label on its own.
  const labelCut = useCutText();
  const labelText = typeof label === "string" ? label : "";
  const plate =
    hover != null && labelCut.cut && labelText !== "" ? (
      <Stack spacing={CONTROLS.gap.wrap}>
        <Typography variant="label">{labelText}</Typography>
        {hover}
      </Stack>
    ) : (
      hover
    );
  const isOpen = editable && (anchor != null || Boolean(openNow));
  const close = () => {
    setAnchor(null);
    setQuery("");
  };

  const T = CONTROLS.plans.chip;
  const chip = (
    <ButtonBase
      ref={dropRef}
      disabled={!editable}
      aria-label={ariaLabel}
      aria-haspopup={editable ? "listbox" : undefined}
      onClick={(e) => (onOpen ? onOpen(e.currentTarget) : editable && setAnchor(e.currentTarget))}
      sx={() => ({
        height: T.h,
        px: CONTROLS.pad.dense,
        gap: CONTROLS.gap.wrap,
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderColor:
          tone === "bad"
            ? "error.main"
            : tone === "hot" || isOpen
              ? "primary.main"
              : tone === "named"
                ? NAMED_COND_COLOR
                : withAlpha(PALETTE_VAR.primary, T.border),
        bgcolor:
          tone === "bad"
            ? withAlpha(PALETTE_VAR.error, T.fill)
            : tone === "named"
              ? `color-mix(in srgb, ${NAMED_COND_COLOR} ${T.fill * 150}%, transparent)`
              : withAlpha(PALETTE_VAR.primary, tone === "hot" ? T.fill * 2 : T.fill),
        color: "text.primary",
        typography: "hint",
        ...(mono && { fontFamily: FONTS.mono }),
        whiteSpace: "nowrap",
        maxWidth: "100%",
        // A chip with words gives way inside a one-line row (its label
        // ellipses); a compact one holds its width.
        ...(compact || steady ? { flex: "none" } : { minWidth: 0 }),
        ...(yields && { flexShrink: T.yields }),
        ...(isOpen && {
          boxShadow: `0 0 0 ${CONTROLS.plans.insert}px ${withAlpha(PALETTE_VAR.primary, CONTROLS.plans.dropRing)}`,
        }),
        "&.Mui-disabled": { color: "text.primary" },
      })}
    >
      {icon}
      {/* A chip that is only its glyph has no label to space the glyph from. */}
      {label != null &&
        (steady && options ? (
          // Every option laid out in ONE cell, unseen; the current one on
          // top — the cell is as wide as the widest of them.
          <Box component="span" sx={{ display: "grid" }}>
            {options.map((o) => (
              <Box
                key={o.key}
                component="span"
                aria-hidden
                sx={{ gridArea: "1 / 1", visibility: "hidden" }}
              >
                {o.label}
              </Box>
            ))}
            <Box component="span" sx={{ gridArea: "1 / 1", color: labelColor }}>
              {label}
            </Box>
          </Box>
        ) : (
          <MeasuredHover label={hover == null ? labelText : ""}>
            {(ref) => (
              <Box
                ref={hover == null ? ref : labelCut.measure}
                component="span"
                sx={{ overflow: "hidden", textOverflow: "ellipsis", color: labelColor }}
              >
                {label}
              </Box>
            )}
          </MeasuredHover>
        ))}
      {editable && !compact && (
        <ExpandMoreRounded sx={{ fontSize: CONTROLS.actionGlyph, color: "text.secondary" }} />
      )}
    </ButtonBase>
  );

  const wrapped =
    face != null ? (
      // The chip's own menu stays its row's: her card, not her menu.
      <ChampFace
        champ={face.champ}
        name={face.name}
        source={face.source}
        menu={false}
        info={plate}
        inRow={compact ? "hold" : yields ? "yield" : undefined}
      >
        {chip}
      </ChampFace>
    ) : hover != null ? (
      <HoverCard
        content={plate}
        placement="bottom-start"
        inRow={compact ? "hold" : yields ? "yield" : undefined}
      >
        {chip}
      </HoverCard>
    ) : (
      chip
    );

  return (
    <>
      {wrapped}
      {anchor && editable && (
        <AnchoredPanel
          anchorEl={anchor}
          onClose={close}
          label={ariaLabel ?? labelText}
          minWidth={CONTROLS.plans.menu.w}
        >
          {options ? (
            <ChoiceList
              options={options}
              neverFilter={neverFilter}
              value={value}
              query={query}
              onQuery={setQuery}
              onPick={(k) => {
                onPick?.(k);
                close();
              }}
            />
          ) : (
            editor?.(close)
          )}
        </AnchoredPanel>
      )}
    </>
  );
}

/** The chip's own list, for an editor that puts something of its own under
 *  it (`NamedChampEditor`: the search for someone the list does not know). */
export function ChoiceList({
  options,
  value,
  query,
  onQuery,
  onPick,
  neverFilter = false,
}: {
  options: Choice[];
  /** Never a filter box (`ChoiceChip`'s `neverFilter`). */
  neverFilter?: boolean;
  value?: string;
  query: string;
  onQuery: (q: string) => void;
  onPick: (key: string) => void;
}) {
  const t = useT();
  // `>=`, the way `PickMenu` reads the same constant: "from this many rows
  // on". Sharing the number while comparing it differently is the exact
  // disagreement the shared constant exists to prevent.
  const searchable = !neverFilter && options.length >= FILTER_FROM;
  // Folded for the ACTIVE language: the options carry RENDERED labels, and
  // `toLowerCase()` maps Turkish I → ı, so a reader typing the word printed
  // on a chip would not match it.
  const fold = useFold();
  const shown = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return options;
    return options.filter((o) => {
      const text = o.search ?? (typeof o.label === "string" ? o.label : "");
      return fold(`${text} ${typeof o.group === "string" ? o.group : ""}`).includes(q);
    });
  }, [options, query, fold]);
  const groups = useMemo(() => {
    const order: string[] = [];
    const by = new Map<string, { head: Choice["group"]; items: Choice[] }>();
    for (const o of shown) {
      // Distinct keys per kind: named groups by name, anonymous divider
      // groups by their id — so two anonymous sections never merge by
      // accident. An empty-string name means "no group", as ever.
      const g =
        o.group == null || o.group === ""
          ? ""
          : typeof o.group === "string"
            ? `s:${o.group}`
            : `d:${o.group.id ?? ""}`;
      if (!by.has(g)) {
        by.set(g, { head: g === "" ? undefined : o.group, items: [] });
        order.push(g);
      }
      by.get(g)!.items.push(o);
    }
    return order.map((g) => ({ key: g, ...by.get(g)! }));
  }, [shown]);

  return (
    <Stack>
      {searchable && (
        <PopoutSearch
          autoFocus
          placeholder={t("pickMenu.filterPlaceholder")}
          value={query}
          onChange={onQuery}
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown.length === 1 && !shown[0].disabled) onPick(shown[0].key);
          }}
        />
      )}
      {/* A MenuList, not a Box: MUI's MenuItem needs the list context, and
          the list owns arrow-key travel between rows. Subheaders sit as
          flat siblings so the roving focus never lands on a wrapper. */}
      <MenuList
        role="listbox"
        autoFocusItem={!searchable}
        sx={{ maxHeight: CONTROLS.plans.menu.maxH, overflowY: "auto" }}
      >
        {groups.flatMap(({ key, head, items }, gi) => [
          // A named group gets its subheader; a divider group separates
          // without labelling — an empty subheader was a 48px menu hole.
          ...(head != null
            ? typeof head === "string" && VISIBLE_GLYPH.test(head)
              ? [<PickMenuHeading key={`h:${key}`}>{head}</PickMenuHeading>]
              : gi > 0
                ? [<Divider key={`h:${gi}`} component="li" />]
                : []
            : []),
          ...items.map((o) => (
            <ChoiceRow
              key={o.key}
              o={o}
              selected={o.key === value}
              disabled={Boolean(o.disabled)}
              onPick={onPick}
            />
          )),
        ])}
        {shown.length === 0 && (
          <Typography variant="hint" sx={{ p: CONTROLS.pad.box, display: "block" }}>
            {t("pickMenu.noMatch")}
          </Typography>
        )}
      </MenuList>
    </Stack>
  );
}

/** A condition's verdict as its catalog word — holds, does not, or unknown
 *  (unreadable data). ONE table for the dot, its hovers and the boards, so
 *  the three states never read differently on two surfaces. */
export function verdictKey(v: boolean | null | undefined): I18nKey {
  return v === true
    ? "cond.verdict.true"
    : v === false
      ? "cond.verdict.false"
      : "cond.verdict.unknown";
}

/** A truth / fired marker with the explanation on hover. `value`: true =
 *  holds, false = does not, null = unknown (unreadable data), "fire" = the
 *  skill priority that acts, "off" = not reached. */
export function TruthDot({
  value,
  tip,
  label,
  quiet = false,
}: {
  value: boolean | null | "fire" | "off";
  tip?: ReactNode;
  /** Short text beside the dot ("true", "on cooldown (2)"). */
  label?: ReactNode;
  /** The label goes into the hover instead of beside the dot: a reason
   *  the reader asks for, not one every row spells out (a plan of twelve skill priorities read "skipped · not X's turn"
   *  eleven times). */
  quiet?: boolean;
}) {
  const t = useT();
  const color =
    value === true
      ? "success.main"
      : value === "fire"
        ? "primary.main"
        : value === null
          ? "warning.main"
          : undefined;
  const dot = (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      <Box
        component="span"
        // The colour says it to the eye; the WORD is the dot's accessible name
        // — its own label where it has one in words ("skipped · …"), since a
        // skipped skill priority wears the unknown colour without being unknown.
        aria-label={
          typeof label === "string"
            ? label
            : t(
                value === "fire"
                  ? "plan.row.fires"
                  : value === "off"
                    ? "plan.row.notReached"
                    : verdictKey(value),
              )
        }
        sx={() => ({
          width: CONTROLS.plans.dot,
          height: CONTROLS.plans.dot,
          borderRadius: CONTROLS.circle,
          flex: "none",
          ...(color
            ? {
                bgcolor: color,
                boxShadow: `0 0 0 ${CONTROLS.plans.insert}px ${withAlpha(
                  value === "fire"
                    ? PALETTE_VAR.primary
                    : value === true
                      ? PALETTE_VAR.success
                      : PALETTE_VAR.warning,
                  CONTROLS.plans.dropRing,
                )}`,
              }
            : { border: CONTROLS.hairline, borderColor: "text.disabled" }),
        })}
      />
      {label != null && !quiet && (
        <Typography variant="hint" sx={{ color: value === "fire" ? "primary.main" : undefined }}>
          {label}
        </Typography>
      )}
    </Stack>
  );
  const hover =
    quiet && label != null ? (
      <Stack spacing={CONTROLS.gap.wrap}>
        <Typography variant="hint">{label}</Typography>
        {tip}
      </Stack>
    ) : (
      tip
    );
  return hover != null ? (
    <HoverCard content={hover} placement="bottom-end" inRow="hold">
      {dot}
    </HoverCard>
  ) : (
    dot
  );
}

/** The other half of `REVEALS_ON_ROW`: shown at rest, hidden while the row
 *  shows its reveals —
 *  a skill priority's number, standing where its grip shows on hover. */
export const ROW_REST = "row-rest";
/**
 * A row's bin waits until the row is pointed at or holds the focus:
 * twelve skill priorities showed twelve bins. Spread into the ROW's
 * `sx` and give the bin's wrapper `className={ROW_REVEAL_CLASS}` — hidden, never
 * removed, so its box stays reserved and nothing shifts when it shows.
 */
export const REVEALS_ON_ROW = {
  [`& .${ROW_REVEAL_CLASS}`]: { visibility: "hidden" },
  [`&:hover .${ROW_REVEAL_CLASS}, &:focus-within .${ROW_REVEAL_CLASS}, &:focus-visible .${ROW_REVEAL_CLASS}`]:
    {
      visibility: "visible",
    },
  [`&:hover .${ROW_REST}, &:focus-within .${ROW_REST}, &:focus-visible .${ROW_REST}`]: {
    visibility: "hidden",
  },
} as const;

/** The wrapper a reveal lives in (`ROW_REVEAL_CLASS`): its box always reserved. */
function RowReveal({ children, keep }: { children: ReactNode; keep?: boolean }) {
  return (
    <Box
      className={keep ? `${ROW_REVEAL_CLASS} ${TOUCH_KEEP_CLASS}` : ROW_REVEAL_CLASS}
      sx={{ display: "inline-flex", flex: "none" }}
    >
      {children}
    </Box>
  );
}

/** A row's bin — the ONE bin every sentence-language row wears, waiting for
 *  the row's hover or focus (`REVEALS_ON_ROW` on the row). `row` = a bin
 *  its row's menu also holds: shown as the surface says (`ROW_GLYPHS`). */
export function RowBin({
  label,
  onClick,
  row = false,
}: {
  label: string;
  onClick: () => void;
  row?: boolean;
}) {
  const lock = useEditLock();
  // A bin no menu holds stays in sight on a touch screen: it has no ⋯.
  const bin = (
    <RowReveal keep={!row}>
      <IconLabel label={label} detail={lock}>
        <IconButton aria-label={label} onClick={onClick} disabled={lock != null}>
          <BinIcon sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
    </RowReveal>
  );
  if (!row) return bin;
  return (
    <>
      <span className={rowGlyphClass("bin")}>{bin}</span>
      {/* A touch screen has no hover to reveal the bin — in its
          place a ⋯ in sight opens the row's menu, which holds Delete too. */}
      <RowMoreButton />
    </>
  );
}

/** The ⋯ that opens its row's menu, as a right-click (a long press) would. */
function RowMoreButton() {
  const t = useT();
  return (
    <Box className={TOUCH_MORE_CLASS} sx={{ flex: "none" }}>
      <IconLabel label={t("common.rowMenu")}>
        <IconButton
          aria-label={t("common.rowMenu")}
          onClick={(e) => {
            const own = e.currentTarget.closest(`[${ROW_MENU_ATTR}]`);
            const r = e.currentTarget.getBoundingClientRect();
            own?.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                clientX: r.left,
                clientY: r.bottom,
              }),
            );
          }}
        >
          <MoreHorizRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
    </Box>
  );
}

/** How a row glyph shows: "off" = only in its ON state. */
type GlyphMode = "off" | "hover" | "always";
/** The factory setting: the switch and the bin when the row is pointed at. */
const FACTORY_GLYPHS: Record<RowGlyph, GlyphMode> = { switch: "hover", not: "off", bin: "hover" };
const ALL_OFF: Record<RowGlyph, GlyphMode> = { switch: "off", not: "off", bin: "off" };

/**
 * The row glyphs of the Skill priorities and Battle goal cards — each row's switch, NOT and
 * bin, which its menu holds as well. A TOGGLE in the
 * card's head: off, no row draws them (a glyph in its ON state still shows —
 * a thing switched off, a NOT that negates); on, each shows as its
 * right-click menu says, when pointed at or always. Unticking the last one
 * goes back to the factory setting. One choice for both cards, kept for the
 * session. Spread `attrs` on the card; put `button` and `menu` in its head.
 */
export function useRowButtons() {
  const t = useT();
  const [state, setState] = useSessionState<{ on: boolean; modes: Record<RowGlyph, GlyphMode> }>(
    "teams:rowGlyphs",
    () => ({ on: false, modes: FACTORY_GLYPHS }),
  );
  const [at, setAt] = useState<MenuAt | null>(null);
  const pick = (g: RowGlyph, m: GlyphMode) =>
    // Picking the lit one again unlights it; none lit is the factory's.
    setState((was) => {
      const modes = { ...was.modes, [g]: was.modes[g] === m ? "off" : m };
      return {
        on: true,
        modes: ROW_GLYPHS.every((x) => modes[x] === "off") ? FACTORY_GLYPHS : modes,
      };
    });
  const label = t(state.on ? "plan.rowButtons.hide" : "plan.rowButtons.show");
  const button = (
    <FlagTile
      label={label}
      detail={t("plan.rowButtons.menuHint")}
      on={state.on}
      onClick={() => setState((was) => ({ ...was, on: !was.on }))}
      bind={rowMenuProps(t("plan.rowButtons.title"), setAt)}
    >
      <TuneRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
    </FlagTile>
  );
  const glyph = { fontSize: CONTROLS.actionGlyph };
  const GLYPH: Record<RowGlyph, { icon: ReactNode; label: I18nKey }> = {
    switch: { icon: <ToggleOnRounded />, label: "plan.rowButtons.switch" },
    not: {
      icon: (
        <Typography variant="label" sx={{ fontWeight: 700 }}>
          {t("cond.not.label")}
        </Typography>
      ),
      label: "plan.rowButtons.not",
    },
    bin: { icon: <BinIcon />, label: "plan.rowButtons.bin" },
  };
  const MODE: Record<"hover" | "always", { icon: ReactNode; label: I18nKey }> = {
    hover: { icon: <AdsClickRounded sx={glyph} />, label: "plan.rowButtons.hover" },
    always: { icon: <VisibilityRounded sx={glyph} />, label: "plan.rowButtons.always" },
  };
  const menu = (
    <RowMenu
      at={at}
      onClose={() => setAt(null)}
      heading={t("plan.rowButtons.title")}
      change={ROW_GLYPHS.map((g) => (
        <MenuRow
          key={g}
          icon={GLYPH[g].icon}
          label={t(GLYPH[g].label)}
          reads
          // The row itself steps through the modes; its two glyphs pick one.
          // off → hover → always → off (picking the lit one unlights it).
          onClick={() => pick(g, state.modes[g] === "off" ? "hover" : "always")}
          trailing={
            <Stack direction="row">
              {(["hover", "always"] as const).map((m) => (
                <IconLabel key={m} label={t(MODE[m].label)}>
                  <IconButton
                    aria-label={t(MODE[m].label)}
                    aria-pressed={state.modes[g] === m}
                    onClick={(e) => {
                      e.stopPropagation();
                      pick(g, m);
                    }}
                    sx={{ color: state.modes[g] === m ? "primary.main" : "text.disabled" }}
                  >
                    {MODE[m].icon}
                  </IconButton>
                </IconLabel>
              ))}
            </Stack>
          }
        />
      ))}
    />
  );
  const modes = state.on ? state.modes : ALL_OFF;
  const attrs = Object.fromEntries(ROW_GLYPHS.map((g) => [rowGlyphAttr(g), modes[g]]));
  return { button, menu, attrs };
}

/** A row's ⋯ (`MoreButton`), revealed with the row's hover or focus. */
export function RowMore({ onOpen }: { onOpen: (at: MenuAt) => void }) {
  return (
    <RowReveal>
      <MoreButton onOpen={onOpen} />
    </RowReveal>
  );
}

/** An EMPTY rule note takes no width until its row is pointed at or
 *  focused, so the rule reads unbroken (`REVEALS_RULE_NOTE`). */
const RULE_NOTE_EMPTY = "rule-note-empty";

/** sx fragment for a row that carries a `RuleNote`: pointing at it or
 *  focusing inside it opens the empty note's field. */
export const REVEALS_RULE_NOTE = {
  [`&:hover .${RULE_NOTE_EMPTY}, &:focus-within .${RULE_NOTE_EMPTY}`]: {
    maxWidth: CONTROLS.plans.ruleNote,
  },
} as const;

/** The tint a lit skill priority lays over the card, for a `RuleNote` to lay under its
 *  words: a skill priority row sets it, transparent while unlit. */
export const SKILL_PRIORITY_TINT_VAR = "--plan-skill-priority-tint";

/**
 * THE note field — an IF's head (`NotedHead`), a skill priority line's rule
 * (`RuleNote`): ONE line, centred; a long one ellipses and unrolls in the
 * app's own hover once it is actually cut (`MeasuredHover`). The host's
 * `draft` (`useTypedDraft`, deferred) commits it on leaving or Enter, so a
 * note is one step of the editor's undo. The host row's own keys (Delete
 * removes it, Enter adds a skill priority, Ctrl+C copies it) are not the field's: it
 * keeps what is typed in it.
 */
function NoteInput({
  draft,
  note,
  noteAria,
  inputRef,
  onRule = false,
}: {
  draft: ReturnType<typeof useTypedDraft>;
  note: string;
  noteAria: string;
  /** The field itself — a menu's "Add a note" focuses it. */
  inputRef?: { current: HTMLInputElement | null };
  /** Standing in a rule: sized by its text (the host measures it), with
   *  room either side so the rule's dashes stop short of the words. */
  onRule?: boolean;
}) {
  const t = useT();
  const lock = useEditLock();
  return (
    <MeasuredHover label={note}>
      {(ref) => (
        <InputBase
          {...draft}
          readOnly={lock != null}
          inputRef={(node: HTMLInputElement | null) => {
            ref(node);
            if (inputRef) inputRef.current = node;
          }}
          placeholder={lock != null ? undefined : t("plan.if.notePlaceholder")}
          inputProps={{ "aria-label": noteAria, ...(onRule && { size: 1 }) }}
          onKeyDown={(e) => {
            e.stopPropagation();
            draft.onKeyDown(e);
            if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLElement).blur();
          }}
          sx={{
            ...(!onRule && { flex: 1 }),
            minWidth: 0,
            typography: "hint",
            color: "text.secondary",
            "& input": {
              p: 0,
              ...(onRule && { px: CONTROLS.pad.dense }),
              textOverflow: "ellipsis",
              textAlign: "center",
            },
          }}
        />
      )}
    </MeasuredHover>
  );
}

/**
 * A NOTE ON A RULE — a skill priority's own IF or IN … IF line
 * starts at the dashed rule under the skill priority, so what it is for is written IN
 * that rule, centred on the card the way an IF block's note is. It is drawn
 * over the top edge of its host (which is `position: relative` and draws no
 * rule of its own), so it takes no height: writing or clearing a note moves
 * nothing. Otherwise it is the one note field (`NoteInput`).
 */
export function RuleNote({
  note,
  noteAria,
  onNote,
  inputRef,
}: {
  note: string;
  noteAria: string;
  /** The note as it was left — trimmed; "" = none. */
  onNote: (text: string) => void;
  /** The field itself — a menu's "Add a note" focuses it. */
  inputRef?: { current: HTMLInputElement | null };
}) {
  const t = useT();
  const draft = useTypedDraft(note, (raw) => onNote(raw.trim()), true);
  const shown = draft.value || note;
  // Fainter and inset from the edges: it parts a skill priority's own lines INSIDE the
  // skill priority, so it must read weaker than the solid rule between two skill priorities. Its
  // two ends are SOLID, thicker and in the IF / IN keywords' own blue,
  // so the line still shows plainly where it starts and
  // stops — as long as an AND / OR joint's rule, so they never outweigh it.
  const cap = (
    <Box
      sx={{
        flex: "none",
        width: CONTROLS.plans.ruleCap,
        borderTop: CONTROLS.plans.condRail.bar,
        borderColor: "primary.main",
      }}
    />
  );
  const rule = (
    <Box
      sx={{
        flex: 1,
        borderTop: CONTROLS.hairline,
        borderTopStyle: "dashed",
        borderColor: "divider",
        opacity: CONTROLS.dimmedOpacity,
      }}
    />
  );
  return (
    <Stack
      direction="row"
      sx={(theme) => ({
        position: "absolute",
        left: theme.spacing(CONTROLS.pad.box),
        right: theme.spacing(CONTROLS.pad.box),
        top: 0,
        transform: "translateY(-50%)",
        alignItems: "center",
        pointerEvents: "none",
      })}
    >
      {cap}
      {rule}
      <Box
        className={shown ? undefined : RULE_NOTE_EMPTY}
        sx={{
          // Sized by the hidden copy of its text under it (the input alone
          // would take its own default width), capped, ellipsed past it.
          display: "inline-grid",
          maxWidth: shown ? CONTROLS.plans.ruleNote : 0,
          overflow: "hidden",
          pointerEvents: "auto",
          // The card's own colour under the words, so the dashed ring of a
          // pointed-at line never runs through them.
          bgcolor: "background.paper",
          backgroundImage: `linear-gradient(var(${SKILL_PRIORITY_TINT_VAR}, transparent), var(${SKILL_PRIORITY_TINT_VAR}, transparent))`,
          "& > *": { gridArea: "1 / 1", minWidth: 0 },
        }}
      >
        <Typography
          variant="hint"
          aria-hidden
          sx={{ visibility: "hidden", whiteSpace: "pre", px: CONTROLS.pad.dense }}
        >
          {shown || t("plan.if.notePlaceholder")}
        </Typography>
        <NoteInput draft={draft} note={note} noteAria={noteAria} inputRef={inputRef} onRule />
      </Box>
      {rule}
      {cap}
    </Stack>
  );
}

/**
 * THE HEAD ROW of a block that carries a NOTE — a plan's IF, a battle goal rule's IF:
 * what the branch or the rule is for, in the user's own words. THREE TRACKS,
 * the outer two equally wide, so the note in the middle is centred on the
 * CARD and not in whatever the handle on one side and
 * the bin on the other leave.
 *
 * The note is ONE line: a long one ellipses and unrolls in the app's own
 * hover once it is actually cut (`MeasuredHover`, on the input). Typed in
 * place and committed on leaving or Enter (`useTypedDraft`), so a note is one
 * step of the editor's undo, not one per keystroke. With nothing written the
 * field waits for the pointer or the focus, like the bin: twelve IFs do not
 * each say "add a note".
 */
export function NotedHead({
  className,
  lead,
  tail,
  note,
  noteAria,
  onNote,
}: {
  /** The class the block's own focus rule reaches this row by. */
  className: string;
  /** The handle and the keyword; the dot, the switch and the bin. */
  lead: ReactNode;
  tail: ReactNode;
  note: string;
  noteAria: string;
  /** The note as it was left — trimmed; "" = none. */
  onNote: (text: string) => void;
}) {
  const draft = useTypedDraft(note, (raw) => onNote(raw.trim()), true);
  return (
    <Box
      className={className}
      sx={{
        display: "grid",
        // Both outer tracks reserve the same floor: a track sized by its own
        // content alone let a wider tail push the note off centre.
        gridTemplateColumns: `minmax(${CONTROLS.plans.headSide}px, 1fr) minmax(0, 6fr) minmax(${CONTROLS.plans.headSide}px, 1fr)`,
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        minHeight: CONTROLS.plans.chip.h,
        ...REVEALS_ON_ROW,
      }}
    >
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        {lead}
      </Stack>
      <Box className={note ? undefined : ROW_REVEAL_CLASS} sx={{ minWidth: 0, display: "flex" }}>
        <NoteInput draft={draft} note={note} noteAria={noteAria} />
      </Box>
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "flex-end", gap: CONTROLS.gap.toolbar }}
      >
        {tail}
      </Stack>
    </Box>
  );
}

/** Keyword column of a sentence row ("IF", "CAST", "THEN"). */
export function Keyword({
  children,
  tone = "primary",
}: {
  children: ReactNode;
  tone?: "primary" | "then" | "else";
}) {
  return (
    <Typography
      variant="info"
      sx={{
        fontWeight: 700,
        color:
          tone === "then" ? "success.main" : tone === "else" ? "text.secondary" : "primary.main",
      }}
    >
      {children}
    </Typography>
  );
}

/**
 * The handle a skill priority or a condition term is dragged by. The ONLY component
 * that calls `useDraggable` for them (scrolling a
 * long Skill priorities list mid-drag crawled). Every `useDraggable` re-renders each
 * time the drop target under the pointer changes — and in a list scrolling
 * under a still pointer that is every few pixels. Called in the row, it
 * re-rendered every row with all its chips; here it re-renders a glyph.
 * The dragged row's ghost comes from the host's own drag state, not from
 * this hook's `isDragging`.
 */
export function DragGrip({
  id,
  data,
  label,
  number,
}: {
  id: string;
  data: Record<string, unknown>;
  label: string;
  /** A skill priority's place in the plan's reading order. It stands in the grip's own
   *  box at rest and gives way to the grip on hover or focus (`ROW_REST`,
   *  under a row spreading `REVEALS_ON_ROW`): no row grows by a column. */
  number?: number;
}) {
  const lock = useEditLock();
  const { setNodeRef, attributes, listeners } = useDraggable({ id, data, disabled: lock != null });
  return (
    <Box
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={DRAG_HANDLE_CLASS}
      aria-label={label}
      sx={{
        display: "inline-flex",
        flex: "none",
        cursor: "grab",
        touchAction: "none",
        color: "text.disabled",
        ...(number != null && {
          display: "inline-grid",
          placeItems: "center",
          "& > *": { gridArea: "1 / 1" },
        }),
      }}
    >
      <DragIndicatorRounded
        className={number != null ? ROW_REVEAL_CLASS : undefined}
        sx={{ fontSize: CONTROLS.actionGlyph }}
      />
      {number != null && (
        <Typography variant="muted" className={ROW_REST} aria-hidden sx={TABULAR}>
          {number}
        </Typography>
      )}
    </Box>
  );
}

/**
 * The drop band between two rows of a skill priority/rule list — the thin insertion
 * line, or the dashed "…or at the end" tail. Both plans boards draw exactly
 * this; they differ only in what their droppable carries, so the id and the
 * data arrive as props.
 *
 * It lived twice (planBoard and rulesBoard) and the copies had already
 * drifted: only one of them corrected the drop index for a downward move.
 */
export function DropGap({
  id,
  data,
  tail = false,
  upright = false,
  off = false,
}: {
  id: string;
  data: Record<string, unknown>;
  tail?: boolean;
  /** A drop here would change nothing: no target, no line. */
  off?: boolean;
  /** The band stands BETWEEN two things side by side (a condition's terms
   *  read across): the same band turned on its end — a real box as wide as
   *  the other is tall, cancelled out by equal negative side margins. */
  upright?: boolean;
}) {
  const t = useT();
  const { setNodeRef: dropRef, isOver: dropOver } = useDroppable({ id, data, disabled: off });
  return (
    <Box
      ref={dropRef}
      sx={{
        // An inline band takes NO layout, and still has to be a box dnd-kit
        // can measure. Both halves are load-bearing:
        //
        // No layout, because bands appear at drag start and one that occupied
        // space grew the list by its height per row — the scroller's thumb
        // resized and everything under the pointer slid, which made a drop
        // into a scrolled list a guessing game.
        //
        // A real box, because dnd-kit measures the droppable ELEMENT's own
        // rect. The first fix for the above made the band zero-tall and hung
        // its hit area on a `::before`, which the rect does not include — so
        // in a plan long enough to scroll every drop between skill priorities found no
        // target and went nowhere. A short list hid
        // it: the seam is still exactly on a zero-height rect's edge, and
        // dnd-kit counts a point ON the edge as inside.
        //
        // So the band is full height and cancels itself out with equal
        // negative margins: a real rect to hit, zero height in the layout.
        // The tail band is different: it sits BELOW everything, so its height
        // shifts nothing.
        ...(tail
          ? {
              ...FRAMED,
              height: CONTROLS.plans.nodeRow,
              borderStyle: "dashed",
              justifyContent: "center",
            }
          : upright
            ? {
                position: "relative",
                alignSelf: "stretch",
                flex: "none",
                width: CONTROLS.plans.chip.h,
                mx: `-${CONTROLS.plans.chip.h / 2}px`,
                pointerEvents: "none",
              }
            : {
                position: "relative",
                height: CONTROLS.plans.chip.h,
                my: `-${CONTROLS.plans.chip.h / 2}px`,
                pointerEvents: "none",
              }),
        display: "flex",
        alignItems: "center",
        ...(dropOver && { borderColor: "primary.main" }),
      }}
    >
      {tail ? (
        // Both words share one cell, the unshown one hidden: the band is as
        // wide as the longer one either way, so a hover moves nothing.
        <Box sx={{ display: "grid", "& > *": { gridArea: "1 / 1", textAlign: "center" } }}>
          <Typography variant="hint" sx={{ visibility: dropOver ? "visible" : "hidden" }}>
            {t("plans.dropHere")}
          </Typography>
          <Typography variant="hint" sx={{ visibility: dropOver ? "hidden" : "visible" }}>
            {t("plans.dropAtTheEnd")}
          </Typography>
        </Box>
      ) : (
        <Box
          sx={() => ({
            // Centred in the band, which is itself pulled out of the layout
            // by its negative margins.
            position: "absolute",
            ...(upright
              ? {
                  top: 0,
                  bottom: 0,
                  left: `${(CONTROLS.plans.chip.h - CONTROLS.plans.insert) / 2}px`,
                  width: CONTROLS.plans.insert,
                }
              : {
                  left: 0,
                  right: 0,
                  top: `${(CONTROLS.plans.chip.h - CONTROLS.plans.insert) / 2}px`,
                  height: CONTROLS.plans.insert,
                }),
            borderRadius: CONTROLS.microRadius,
            bgcolor: dropOver ? "primary.main" : "transparent",
            boxShadow: dropOver
              ? `0 0 0 ${CONTROLS.hairline}px ${withAlpha(PALETTE_VAR.primary, CONTROLS.plans.dropRing)}`
              : "none",
          })}
        />
      )}
    </Box>
  );
}
