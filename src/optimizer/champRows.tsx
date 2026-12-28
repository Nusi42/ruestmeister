// How ONE champion is drawn in a list — the table row, its header, and the
// portrait-grid cell. Extracted from `champTable.tsx` so the Teams screen's
// member list draws the SAME rows rather than a lookalike of its own:
// the two hosts differ in what they list (a roster vs one saved
// team's members) and what they do with a row, never in what a champion
// looks like.
//
// The CARD view is not here: it is `ChampCard` (gearDetail.tsx), which wraps
// the same `ChampSummary` the hover plate shows.
//
// Every size value is a CONTROLS token (check:ui keeps this file at zero).
import { grouped } from "../i18n/locale";
import type { SavedGearOf } from "../champFacesContext";
import { nameWithCopy, useCopyMarks } from "../copyMarks";
import { ChampFace } from "../champFaceParts";
import type { FaceSource } from "../faceCard";
import { LeavingRing, type Leaving } from "../selectedOnly";
import { UsageMark } from "../usageMark";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import TableCell from "@mui/material/TableCell";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Typography from "@mui/material/Typography";
import type { HeroBaseStats, HeroRow, RosterChamp, RosterDamageRow } from "../api";
import {
  Explainer,
  IconLabel,
  SetIcon,
  TagMarks,
  MeasuredHover,
  useNowMs,
  rowMenuProps,
  type MenuAt,
} from "../components";
import {
  AuraClauseText,
  auraScope,
  auraStrength,
  BlessingBadge,
  RelicBadge,
  RoleMark,
  RoleName,
} from "../champIdentity";
import {
  altFormOf,
  focusHasClause,
  focusHasSet,
  focusHasTag,
  NO_FOCUS,
  type RowFocus,
  shownForm,
} from "../filters/champDims";
import { ChampAvatar, factionLabel, rosterShortName } from "../rosterPicker";
import { badgeDrop } from "../champIdentity";
import { MasteriesBadge } from "./masteryTree";
import {
  colFloor,
  CONTROLS,
  DAMAGE_COLOR,
  DRAG_HANDLE_CLASS,
  STAT_COLORS,
  NO_VALUE,
} from "../theme";
import { damageDetail, type RosterDamageMap } from "./rosterDamage";
import {
  type AccountData,
  auraClausesOf,
  CHAMP_LOCATION_LABEL_MID,
  champLocation,
  fmtIgnoreDef,
  fmtStatValue,
  HP_AXIS,
  setAmount,
  setName,
  STAT_COUNT,
  STAT_LABELS,
  STAT_ORDER,
  type Tag,
  type UiChampion,
} from "./model";
import { useT, type I18nKey, type TranslateFn } from "../i18n";

const T = CONTROLS.champTable;

/** champion + role + Lv + stats + eHP + Ignore DEF + Damage + gear + relic +
 *  blessing + mastery + aura + tags + last used */
export const COLUMN_COUNT = 13 + STAT_COUNT;

/** Explicit per-column widths — with `tableLayout: fixed` the browser never
 *  re-measures as virtualized rows mount, so nothing wiggles. */
export const TABLE_WIDTH =
  T.name +
  T.role +
  T.level +
  T.stat * STAT_COUNT +
  T.derived * 2 +
  T.damage +
  T.gear +
  T.blessing +
  T.relic +
  T.mastery +
  T.aura +
  T.tags +
  T.lastUsed;

/** The widths a table too wide for its box
 *  tries before its columns go in pages — the role as its glyph, each column
 *  sized to its header or its widest value, the sort arrow hung beside the
 *  header instead of beside its text (`COMPACT_TABLE_SX`). */
const colWidths = (compact: boolean) => (compact ? { ...T, ...T.compact } : T);
const widthOf = (W: ReturnType<typeof colWidths>, catalogue: boolean) =>
  W.name +
  W.role +
  W.stat * STAT_COUNT +
  W.derived +
  W.aura +
  (catalogue
    ? 0
    : W.level +
      W.derived +
      W.damage +
      W.gear +
      W.blessing +
      W.relic +
      W.mastery +
      W.tags +
      W.lastUsed);
/** The table's width, compact or not, of copies or of kinds. */
export const tableWidth = (compact: boolean, catalogue: boolean) =>
  widthOf(colWidths(compact), catalogue);
/** The compact table's cells: narrower padding, and the sort arrow outside
 *  the header's flow so a header is only as wide as its word. */
export const COMPACT_TABLE_SX = {
  "& th, & td": { px: T.compact.cellPad },
  "& .MuiTableSortLabel-root": { position: "relative" },
  "& .MuiTableSortLabel-icon": { position: "absolute", m: 0, left: "100%" },
  "& .MuiTableCell-alignRight .MuiTableSortLabel-icon": { left: "auto", right: "100%" },
} as const;

/** The columns only a copy fills, each with its width — spelled ONCE: a
 *  catalogue's table (`catalogue` on the head and the rows) leaves them
 *  out, and its width, its column count and its sort menu follow from here. */
const COPY_COLUMN_WIDTHS = {
  level: T.level,
  igdef: T.derived,
  damage: T.damage,
  gear: T.gear,
  relic: T.relic,
  blessing: T.blessing,
  mastery: T.mastery,
  tags: T.tags,
  lastUsed: T.lastUsed,
} as const satisfies Partial<Record<SortKey, number>>;
export const COPY_COLUMNS = Object.keys(COPY_COLUMN_WIDTHS) as SortKey[];

/** A catalogue's table: who she is and her sheet — no copy column. */
export const CATALOGUE_TABLE_WIDTH =
  TABLE_WIDTH - Object.values(COPY_COLUMN_WIDTHS).reduce((a, w) => a + w, 0);
export const CATALOGUE_COLUMN_COUNT = COLUMN_COUNT - COPY_COLUMNS.length;

/**
 * The Aura column's cell: her clauses, one per line, coloured by the axis
 * each lifts so the column can be swept for "who brings SPD".
 *
 * Three states, all silent: a sheet still in flight draws nothing (the cell
 * fills in when it lands, which on a virtualized scroll is a frame or two),
 * a champion with no aura gets the dash every empty cell in this table uses,
 * and a scope only appears where there is one.
 */
function AuraCell({
  base,
  focus,
}: {
  base: HeroBaseStats | null | undefined;
  /** Which clauses the active aura filter asked for — the rest dim. */
  focus: RowFocus;
}) {
  const t = useT();
  // Undefined = not read yet; null = read, and the corpus has no sheet. Only
  // the second is an answer, so only it draws the dash.
  if (base === undefined) return null;
  const clauses = auraClausesOf(base);
  if (clauses.length === 0) return <Typography variant="hint">{NO_VALUE}</Typography>;
  return (
    <Stack spacing={0}>
      {clauses.map((c, i) => (
        // Cut, the clause unrolls in the words `AuraClauseText` draws.
        <MeasuredHover
          key={i}
          label={[auraStrength(c), auraScope(c, t, factionLabel)].filter(Boolean).join(" ")}
        >
          {(ref) => (
            <Typography
              ref={ref}
              variant="hint"
              noWrap
              sx={focusHasClause(focus, c) ? undefined : DIM_SX}
            >
              <AuraClauseText clause={c} factionName={factionLabel} />
            </Typography>
          )}
        </MeasuredHover>
      ))}
    </Stack>
  );
}

// Row-level `sx` objects, hoisted OUT of the render. An inline object literal
// is a new identity every time, so emotion re-serializes the same style for
// every row on every scroll frame — with ~14 cells a row that dominated the
// scroll cost (measured 112 ms median per scroll step; ~33 ms hoisted).
export const ROW_SX = { cursor: "default", userSelect: "none" } as const;
export const ROW_STYLE = { height: T.row } as const;
const LEAVING_ROW_STYLE = { height: T.row, opacity: CONTROLS.leavingOpacity } as const;
export const SPACER_CELL_SX = { p: 0, border: 0 } as const;
// Relative: a noted champion's dot (`NoteDot`) hangs in its corner.
const NAME_CELL_SX = { width: T.name, position: "relative" } as const;
// The zero min width: inside the hover's flex anchor a flex item will not shrink
// below its content, so the name never ellipsed and ran into the next column.
const NAME_STACK_SX = { alignItems: "center", minWidth: 0 } as const;
const NAME_LINE_SX = { display: "flex", alignItems: "baseline", minWidth: 0 } as const;
/** The empowerment never gives way: the name is what ellipses. */
const EMPOWER_SX = { flexShrink: 0 } as const;
const NAME_BOX_SX = { minWidth: 0 } as const;
const SETS_STACK_SX = { alignItems: "center", overflow: "hidden" } as const;
const SET_ITEM_SX = { alignItems: "center" } as const;
/** An item the column's filter did not ask for (see `RowFocus`). */
const DIM_SX = { opacity: CONTROLS.unmatchedItemOpacity } as const;
const SET_ITEM_SX_DIM = { ...SET_ITEM_SX, ...DIM_SX } as const;
const NAME_SX = { fontWeight: 600, lineHeight: T.nameLH } as const;
const NAME_SX_SELECTED = { ...NAME_SX, color: "primary.main" } as const;

/** Everything one row draws, already derived. The hosts build these — the
 *  roster from its own sheets, the Teams screen from its members — so this
 *  module never has to know which list it is in. */
export type ChampRowData = {
  row: RosterChamp;
  champ?: UiChampion;
  totals: number[] | null;
  isAlt: boolean;
  sets: [number, number][];
  ehpVal: number | null;
  igdef: number | null;
  hasGear: boolean;
  tags: Tag[];
  damage?: RosterDamageRow;
};

/** The sortable columns, in the order the header shows them. */
export type SortKey =
  | "roster"
  | "name"
  | "level"
  | `stat${number}`
  | "ehp"
  | "igdef"
  | "damage"
  | "role"
  | "gear"
  | "relic"
  | "blessing"
  | "mastery"
  | "aura"
  | "tags"
  | "lastUsed"
  // The Souls view's own orders (the Index page).
  | "soulGrade"
  | "copies";

/** Which way a column sorts on its FIRST click: a number wants its biggest
 *  first, a word or a kind (a name, a role, a set, an aura's stat) wants its
 *  own order from the top. */
export function sortsAscFirst(key: SortKey): boolean {
  return !(
    key === "level" ||
    key === "ehp" ||
    key === "igdef" ||
    key === "damage" ||
    key === "lastUsed" ||
    key === "soulGrade" ||
    key === "copies" ||
    key.startsWith("stat")
  );
}

/** Where she is and which body this row shows — the identity cell's facts
 *  that the champion card does NOT carry (it states her faction itself), so
 *  the portrait's hover adds exactly these on a plate above the card. */
function placeFacts(row: ChampRowData["row"], isAlt: boolean, t: TranslateFn): (string | null)[] {
  return [
    champLocation(row) !== "collection" ? t(CHAMP_LOCATION_LABEL_MID[champLocation(row)]) : null,
    isAlt ? t("champTable.altForm") : null,
  ];
}

/** A champion the picker has words about (`ChampTable.noteOf`): a small
 *  dot in her cell's corner, out of flow, so a marked cell moves nothing. */
export function NoteDot() {
  return (
    <Box
      aria-hidden
      data-testid="champ-note-dot"
      sx={{
        position: "absolute",
        top: CONTROLS.gap.wrap,
        right: CONTROLS.gap.wrap,
        width: CONTROLS.dotSize,
        height: CONTROLS.dotSize,
        borderRadius: CONTROLS.circle,
        bgcolor: "info.main",
        pointerEvents: "none",
      }}
    />
  );
}

/** A note's words over a champion's card — the plate `ChampFace` stacks
 *  above it, so the face never opens two hovers. */
export function NoteWords(props: { note: string }) {
  return <Typography variant="body">{props.note}</Typography>;
}

/** The champion IDENTITY cell — portrait, name, and the `·`-joined facts
 *  under it. The one place a champion is named in a list. */
export function ChampNameCell({
  data,
  selected = false,
  isAlt = false,
  affinity,
  source,
  info,
  t,
}: {
  data: ChampRowData;
  /** The subject of the surrounding page, if any (the optimizer's champion) —
   *  drawn in the accent so the row it is about stands out. */
  selected?: boolean;
  isAlt?: boolean;
  /** The affinity the SHOWN body wears, where a host shows the other body
   *  (`shownForm`); absent = the row's own. */
  affinity?: string | null;
  /** What the portrait is (`docs/face-cards.md`). */
  source: FaceSource;
  /** Words above the card: the place facts the card does not carry. */
  info?: ReactNode;
  t: TranslateFn;
}) {
  const { row, champ } = data;
  const shown = affinity !== undefined && affinity !== row.affinity ? { ...row, affinity } : row;
  // A no-break space: a flex item's edge would swallow a plain one.
  const empower = row.empower > 0 ? `\u00A0+${row.empower}` : "";
  const name = nameWithCopy(row.name ?? "", row, useCopyMarks());
  const nameLine = `${name}${empower}`;
  // A `·`-joined LIST of facts, not a sentence: the parts are collected and
  // joined once, so no fragment carries a separator of its own. The faction
  // and place words are the game's / the catalog's; only "alt form" is
  // written here.
  const factLine = [
    row.faction ? factionLabel(row.faction) : NO_VALUE,
    ...placeFacts(row, isAlt, t),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    // The WHOLE cell is her face: hovering the portrait or the name opens her
    // card, which states both lines in full (the facts ride `info`), so a cut
    // line adds no plate of its own. Her menu is the row's (`menu={false}`).
    <ChampFace champ={champ ?? row} name={nameLine} source={source} info={info} menu={false}>
      <Stack direction="row" spacing={1} sx={NAME_STACK_SX}>
        {/* The band carries all three marks here too, at
          `markSmall` — three chips only fit a 34px portrait that tiny. It is a
          glance-level echo of the full-size Relic/Blessing/Mastery columns
          further along the row, not the place they are read. */}
        <ChampAvatar
          champ={shown}
          size={CONTROLS.avatar.table}
          stars
          affinity
          identity={champ ?? row}
          badgeSize={CONTROLS.champBadgeRow.markSmall}
          copy="bare"
        />
        {/* (`data-col-name`: what a pinned column too narrow drops.) */}
        <Box data-col-name="" sx={NAME_BOX_SX}>
          <Box sx={NAME_LINE_SX}>
            <MeasuredHover label="">
              {(ref) => (
                <Typography
                  ref={ref}
                  variant="body"
                  noWrap
                  sx={selected ? NAME_SX_SELECTED : NAME_SX}
                >
                  {name}
                </Typography>
              )}
            </MeasuredHover>
            {empower !== "" && (
              <Typography variant="body" sx={[selected ? NAME_SX_SELECTED : NAME_SX, EMPOWER_SX]}>
                {empower}
              </Typography>
            )}
          </Box>
          <MeasuredHover label="">
            {(ref) => (
              <Typography ref={ref} variant="hint" noWrap>
                {factLine}
              </Typography>
            )}
          </MeasuredHover>
        </Box>
      </Stack>
    </ChampFace>
  );
}

/** The champion table's HEADER row. `sortable` renders each sort control; a
 *  host with nothing to sort (one team's members are shown in the team's own
 *  order) passes none and gets the same columns as plain labels. */
export function ChampTableHead({
  assumedIgnoreDef,
  sortable,
  damageTip,
  ehpTip,
  trailing,
  catalogue = false,
  compact = false,
}: {
  /** The rows are champion kinds, not copies: the copy columns are left out
   *  (`CATALOGUE_TABLE_WIDTH`). */
  catalogue?: boolean;
  /** The compact widths (`tableWidth`). */
  compact?: boolean;
  assumedIgnoreDef: number;
  /** Absent = the columns are labels, not buttons. */
  sortable?: {
    sortKey: SortKey;
    sortAsc: boolean;
    onSort: (key: SortKey) => void;
  };
  /** The damage column's hover, as a KEY — translated here, where `t` is. */
  damageTip: I18nKey;
  /** Names the assumed attacker when there is one (Settings → Champion
   *  stats), so an eHP column always says what it was read against. */
  ehpTip: (ignoreDef: string) => string;
  /** Extra header cells AFTER the tags column — paired with
   *  `ChampTableRow.trailing`, which fills them per row. */
  trailing?: ReactNode;
}) {
  const t = useT();
  const W = colWidths(compact);
  const header = (
    key: SortKey,
    label: ReactNode,
    width: number,
    align: "left" | "right" = "right",
  ) => (
    <TableCell
      key={String(key)}
      align={align}
      sx={{ width, whiteSpace: "nowrap" }}
      style={colFloor(width)}
    >
      {sortable ? (
        <TableSortLabel
          active={sortable.sortKey === key}
          // An INACTIVE column shows the direction it would sort in when
          // first clicked, not the active column's — otherwise every header
          // arrow flips together.
          direction={
            sortable.sortKey === key
              ? sortable.sortAsc
                ? "asc"
                : "desc"
              : sortsAscFirst(key)
                ? "asc"
                : "desc"
          }
          onClick={() => sortable.onSort(key)}
        >
          {label}
        </TableSortLabel>
      ) : (
        label
      )}
    </TableCell>
  );
  return (
    <TableRow>
      {header(
        "name",
        <Box component="span" data-col-name="">
          {t("champTable.colChampion")}
        </Box>,
        W.name,
        "left",
      )}
      {/* Her role — beside the name because it is identity, not a number; a
          glyph and the word, since four glyphs of our own are not a
          vocabulary anyone knows yet. */}
      {header("role", t("champTable.colRole"), W.role, "left")}
      {!catalogue && header("level", t("champTable.colLevel"), W.level)}
      {STAT_ORDER.map((axis) =>
        header(
          `stat${axis}`,
          <Box component="span" sx={{ color: STAT_COLORS[axis] }}>
            {STAT_LABELS[axis]}
          </Box>,
          W.stat,
        ),
      )}
      {/* eHP is only defined against an attacker, so the column says which one
          it assumed whenever that is not "none". */}
      {header(
        "ehp",
        assumedIgnoreDef > 0 ? (
          <Explainer tip={ehpTip(fmtIgnoreDef(assumedIgnoreDef))}>
            <Box component="span">{t("champTable.colEhpAssumed")}</Box>
          </Explainer>
        ) : (
          t("champTable.colEhp")
        ),
        W.derived,
      )}
      {!catalogue && header("igdef", t("champTable.colIgnoreDef"), W.derived)}
      {/* Her strongest damaging skill against the Settings enemy — the
          offensive half of the derived pair, so it sits beside the defensive
          ones. */}
      {!catalogue &&
        header(
          "damage",
          <Explainer tip={t(damageTip)}>
            <Box component="span" sx={{ color: DAMAGE_COLOR }}>
              {t("champTable.colDamage")}
            </Box>
          </Explainer>,
          W.damage,
        )}
      {/* The identity columns sort too: by the set's,
          relic's, blessing's or mastery's NAME, by the aura clause by clause
          (stat, then strength, then scope), by the tags' labels — and where a
          filter on that column is narrowing, by the lit items alone. */}
      {!catalogue && header("gear", t("champTable.colGear"), W.gear, "left")}
      {!catalogue && header("relic", t("champTable.colRelic"), W.relic, "left")}
      {!catalogue && header("blessing", t("champTable.colBlessing"), W.blessing, "left")}
      {!catalogue && header("mastery", t("champTable.colMastery"), W.mastery, "left")}
      {/* Her own aura — what she GIVES the team she leads, which is what
          picking a leader is decided on. Spelled out rather than iconified:
          the strength is the answer, and no sprite can carry "+33% ATK in
          the Arena". */}
      {header(
        "aura",
        <Explainer tip={t("aura.colTip")}>
          <Box component="span">{t("aura.ownLabel")}</Box>
        </Explainer>,
        W.aura,
        "left",
      )}
      {!catalogue && header("tags", t("champTable.colTags"), W.tags, "left")}
      {!catalogue && header("lastUsed", t("usage.lastUsed"), W.lastUsed, "left")}
      {trailing}
    </TableRow>
  );
}

/** ONE champion table row. The identity cell carries her face and, in
 *  a host that drags, the drag handle — everything to its right is data, kept
 *  clean to sweep. */
export function ChampTableRow({
  data,
  account,
  heroOf,
  selected = false,
  checked = false,
  cursor = false,
  onClick,
  onDoubleClick,
  wrapName,
  trailing,
  aura,
  focus = NO_FOCUS,
  leaving,
  onHold,
  saved,
  menu,
  rosterDamage,
  catalogue = false,
  compact = false,
  note = null,
}: {
  /** The compact table (`tableWidth`) — her role as its glyph,
   *  named on hover and on a tap. */
  compact?: boolean;
  /** Words the host has about her (`ChampTable.noteOf`): a dot in her name
   *  cell, the words above her card on its hover. */
  note?: string | null;
  /** A champion kind, not a copy: her face shows who she is, and the copy
   *  columns are left out (`ChampTableHead.catalogue`). */
  catalogue?: boolean;
  data: ChampRowData;
  account: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The roster-wide damage sweep: her face's card shows her best-skill
   *  damage beside her other stats (`FaceSource` copy's `rosterDamage`). */
  rosterDamage?: RosterDamageMap | null;
  /** Her type's base sheet, for the Aura column: undefined = not read yet
   *  (the cell stays blank), null = read and she has none (the dash). The
   *  host reads sheets for its visible window (`useHeroAuras`) — batched
   *  there rather than one fetch per row. */
  aura?: HeroBaseStats | null;
  /** What the host's filter LIGHTS in the multi-item cells (sets, aura,
   *  tags) — the rest of each cell dims. Everything lit when absent. */
  focus?: RowFocus;
  /** The page's own subject — drawn in the accent. */
  selected?: boolean;
  /** Ticked. */
  checked?: boolean;
  cursor?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  /** Wraps the identity cell's content — how a host adds a drag source
   *  without this module knowing anything about dnd. */
  wrapName?: (name: ReactNode) => ReactNode;
  /** Extra cells AFTER the tags column (the Teams screen's gear state and
   *  its per-member buttons). A host that adds none keeps the roster's own
   *  column count. */
  trailing?: ReactNode;
  /** Selected only: this row was unticked and is on its way out. */
  leaving?: Leaving;
  /** The pointer entered (true) or left (false) a leaving row. */
  onHold?: (paused: boolean) => void;
  /** A team's saved gear for her: her face's card then shows it beside what
   *  she wears (Saved | Now). */
  saved?: SavedGearOf | null;
  /** Her menu on the row's right-click (`rowMenuProps`), where the host has
   *  none of its own. */
  menu?: { title: string; open: (at: MenuAt) => void };
}) {
  const t = useT();
  const nowMs = useNowMs();
  const { row, champ, totals, sets, ehpVal, igdef, hasGear, tags, damage } = data;
  // The body on show decides the role and affinity the row wears; her other
  // body's role, where it differs, rides beside it dimmed — so a Mythical
  // reads as both of what she is, and a role filter lights the one it found.
  const shown = shownForm({ row, aura, isAlt: data.isAlt });
  const alt = altFormOf({ row, aura });
  const otherRole = alt && alt.role !== row.role ? (data.isAlt ? row.role : alt.role) : null;
  // What the identity cell says that the card does not: her place, the body.
  const extraFacts = placeFacts(data.row, data.isAlt, t).filter(Boolean).join(" · ");
  // The portrait opens her card: her current state, or the saved gear of the
  // team the host shows her in (Saved | Now). Her place rides a plate above
  // it.
  const hovered = (
    <ChampNameCell
      data={data}
      selected={selected}
      isAlt={data.isAlt}
      affinity={shown.affinity}
      source={
        champ && !catalogue
          ? { k: "copy", heroId: champ.id, saved, rosterDamage }
          : { k: "kind", typeId: data.row.typeId }
      }
      info={
        note == null && extraFacts === "" ? undefined : (
          <Stack spacing={CONTROLS.gap.wrap}>
            {note != null && <NoteWords note={note} />}
            {extraFacts !== "" && <Typography variant="hint">{extraFacts}</Typography>}
          </Stack>
        )
      }
      t={t}
    />
  );
  return (
    <TableRow
      hover
      data-cursor={cursor ? "true" : undefined}
      // The SUBJECT row — the champion the host is showing behind this
      // dialog. It is drawn in the accent colour alone, which a screen reader
      // cannot see and a colour-blind reader may not either, so it is stated
      // as well as painted. Distinct from `selected` (the tick, = membership).
      aria-current={selected ? "true" : undefined}
      selected={checked}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      {...(menu ? rowMenuProps(menu.title, menu.open) : {})}
      onMouseEnter={leaving ? () => onHold?.(true) : undefined}
      onMouseLeave={leaving ? () => onHold?.(false) : undefined}
      style={leaving ? LEAVING_ROW_STYLE : ROW_STYLE}
      sx={ROW_SX}
    >
      <TableCell sx={NAME_CELL_SX}>
        {leaving ? (
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={NAME_STACK_SX}>
            <Box sx={NAME_BOX_SX}>{wrapName ? wrapName(hovered) : hovered}</Box>
            <LeavingRing leaving={leaving} />
          </Stack>
        ) : wrapName ? (
          wrapName(hovered)
        ) : (
          hovered
        )}
        {note != null && <NoteDot />}
      </TableCell>
      <TableCell>
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={SET_ITEM_SX}>
          {compact ? <RoleMark role={shown.role} label /> : <RoleName role={shown.role} />}
          {otherRole && (
            <Box sx={DIM_SX}>
              <RoleMark role={otherRole} label />
            </Box>
          )}
        </Stack>
      </TableCell>
      {!catalogue && <TableCell align="right">{row.level}</TableCell>}
      {STAT_ORDER.map((axis) => (
        <TableCell key={axis} align="right">
          {totals ? fmtStatValue(axis, totals[axis]) : "·"}
        </TableCell>
      ))}
      <TableCell align="right">{ehpVal != null ? fmtStatValue(HP_AXIS, ehpVal) : "·"}</TableCell>
      {!catalogue && (
        <>
          <TableCell align="right">{igdef != null ? fmtIgnoreDef(igdef) : "·"}</TableCell>
          {/* Blank until the sweep lands — this table's own "no value" mark, so a
          pending column reads like every other uncaptured cell rather than as
          a zero. A partial estimate is a floor and says so with "≥". */}
          <TableCell align="right" sx={{ color: DAMAGE_COLOR }}>
            {damage ? (
              <IconLabel label={damageDetail(t, damage)}>
                <Box component="span" aria-label={damageDetail(t, damage)}>
                  {damage.partial ? "≥" : ""}
                  {grouped(Math.round(damage.damage))}
                </Box>
              </IconLabel>
            ) : (
              "·"
            )}
          </TableCell>
          <TableCell>
            {sets.length === 0 ? (
              <Typography variant="hint">{hasGear ? t("champTable.noSets") : NO_VALUE}</Typography>
            ) : (
              <Stack direction="row" spacing={0.75} sx={SETS_STACK_SX}>
                {/* Icon-only: each set's name and how much
                of it is worn on its hover plate. */}
                {sets.map(([s, n]) => (
                  <IconLabel key={s} label={setName(s, t)} detail={setAmount(s, n, t)}>
                    <Stack
                      direction="row"
                      spacing={0.25}
                      sx={focusHasSet(focus, s) ? SET_ITEM_SX : SET_ITEM_SX_DIM}
                    >
                      <SetIcon setKindId={s} />
                      {n > 1 && <Typography variant="hint">×{n}</Typography>}
                    </Stack>
                  </IconLabel>
                ))}
              </Stack>
            )}
          </TableCell>
          {/* Icon-only: the relic, the blessing and the
          bottom-row mastery as bare art, a column each, in the cluster's one
          order, named on hover; the hover card spells them out. */}
          <TableCell>
            <RelicBadge champ={champ ?? row} />
          </TableCell>
          <TableCell>
            <BlessingBadge champ={champ ?? row} />
          </TableCell>
          <TableCell>
            <MasteriesBadge masteryIds={champ?.masteryIds ?? []} />
          </TableCell>
        </>
      )}
      <TableCell>
        <AuraCell base={aura} focus={focus} />
      </TableCell>
      {!catalogue && (
        <>
          <TableCell>
            {/* Under a tag filter the tags it asked for lead and the rest follow
            dimmed — the split is what lets one `TagMarks` stay one list. */}
            {focus.tags == null ? (
              <TagMarks tags={tags} />
            ) : (
              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={SET_ITEM_SX}>
                <TagMarks tags={tags.filter((s) => focusHasTag(focus, s.id))} />
                <Box sx={DIM_SX}>
                  <TagMarks tags={tags.filter((s) => !focusHasTag(focus, s.id))} />
                </Box>
              </Stack>
            )}
          </TableCell>
          <TableCell>
            <UsageMark
              entry={account.usage.champions.get(row.id)}
              nowMs={nowMs}
              data={account}
              heroOf={heroOf}
              withWearer={false}
            />
          </TableCell>
        </>
      )}
      {trailing}
    </TableRow>
  );
}

const GRID = CONTROLS.champGrid;

/** The portrait cell's stand-in while a scroll is in flight (see
 *  `useRealized` in champTable.tsx): the same box, a disc where the avatar
 *  goes and a line where the name goes, so the band it fills is painted and
 *  nothing moves when the real cell takes its place. */
export function ChampGridCellSkeleton() {
  return (
    <Stack
      spacing={CONTROLS.gap.wrap}
      sx={{
        width: GRID.cellW,
        height: GRID.cell,
        alignItems: "center",
        boxSizing: "border-box",
        pt: `${GRID.starPad}px`,
      }}
    >
      <Skeleton variant="circular" width={GRID.avatar} height={GRID.avatar} />
      <Skeleton variant="text" width={GRID.avatar} />
    </Stack>
  );
}

/** ONE portrait-grid cell — the avatar, its identity band, and a reserved
 *  name band under it. The roster's grid and the Teams screen's member grid
 *  are the same cell; only what a host hangs under it (`footer` — the Teams
 *  gear state) and what a click does differ. */
export function ChampGridCell({
  row,
  champ,
  selected = false,
  checked = false,
  cursor = false,
  onClick,
  onDoubleClick,
  menu,
  footer,
  height = GRID.cell,
  noted = false,
  grip,
  dim = false,
}: {
  /** The cell is a drag grip (the Teams screen's members): dnd-kit's ref
   *  and handle props land on the cell itself, as its name. */
  grip?: { ref: (el: HTMLElement | null) => void; props: Record<string, unknown> };
  /** Faded: the cell being dragged, its origin left behind. */
  dim?: boolean;
  /** The host has words about her (`NoteDot`). */
  noted?: boolean;
  row: RosterChamp;
  /** The synced record, when there is one — it carries the blessing and
   *  relic the identity band draws. */
  champ?: UiChampion;
  /** The page's own subject — STATED (`aria-current`), as the table row
   *  states it: a picker opens in this view, and the host that follows the
   *  user's pointing reports where the page is, which a screen reader must
   *  be able to read off the cell. Distinct from `checked` (the tick). */
  selected?: boolean;
  checked?: boolean;
  cursor?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  /** Her menu: what a right-click, the Menu key and the outline reach. */
  menu?: { title: string; open: (at: MenuAt) => void };
  /** A reserved line UNDER the name band (the Teams grid's gear-state glyph).
   *  The host sets `height` to match, so the cell's budget stays exact. */
  footer?: ReactNode;
  /** The cell box height — square by default; a host adding a `footer` passes
   *  its own taller box. Width is always the grid's cell. */
  height?: number;
}) {
  // A name on two lines needs the whole band, so the identity marks move up
  // onto the art; on one line they hang below it as the game's card has
  // them, and the line starts under them.
  const nameRef = useRef<HTMLDivElement>(null);
  const [twoLines, setTwoLines] = useState(false);
  useLayoutEffect(() => {
    const el = nameRef.current;
    if (!el) return;
    const measure = () => setTwoLines(el.offsetHeight > GRID.nameFont * GRID.nameLineHeight * 1.5);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <Stack
      ref={grip?.ref}
      aria-label={grip ? (row.name ?? undefined) : undefined}
      {...grip?.props}
      className={grip ? DRAG_HANDLE_CLASS : undefined}
      data-cursor={cursor ? "true" : undefined}
      aria-current={selected ? "true" : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      {...(menu ? rowMenuProps(menu.title, menu.open) : {})}
      sx={{
        width: GRID.cellW,
        height,
        alignItems: "center",
        // The star row hangs ABOVE the avatar box (absolute, negative top) —
        // reserve that overhang inside the cell or the selection border paints
        // straight through the stars. Border-box, so
        // the cell keeps its exact budget.
        boxSizing: "border-box",
        pt: `${GRID.starPad}px`,
        position: "relative",
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderColor: checked ? "primary.main" : "transparent",
        bgcolor: checked ? "action.selected" : "transparent",
        cursor: grip ? "grab" : "default",
        ...(grip && { touchAction: "none" }),
        ...(dim && { opacity: CONTROLS.plans.ghost.left }),
        userSelect: "none",
        "&:hover": { bgcolor: "action.hover" },
      }}
    >
      {/* Affinity, blessing and relic ride ONE row on the avatar's bottom
          edge (the game's own order and treatment) — out of flow, so the cell
          keeps its exact budget whether or not a champion has any. Under a
          two-line name they stay inside the art, or the name would lose its
          first letters; a one-line name starts below them. */}
      <ChampAvatar
        champ={row}
        size={GRID.avatar}
        stars
        affinity
        identity={champ ?? row}
        badgeSize={GRID.identityIcon}
        badgesInside={twoLines}
      />
      {/* The name band is RESERVED, not hugged: a fixed height with its own
          line-height keeps descenders off the cell edge and stops rows
          shifting between short and wrapped names. Short name here (the full
          one is on the hover card) — full names do not fit a portrait cell at
          any sane size. */}
      <Box
        sx={{
          height: GRID.nameBand,
          // minWidth 0 + alignSelf stretch keep the band INSIDE the cell: a
          // flex child defaults to min-content width, so a long unbroken label
          // would otherwise push past the cell and overlap its neighbours.
          alignSelf: "stretch",
          minWidth: 0,
          // A real gutter, not a hairline: without it a long label fills the
          // cell edge to edge and visually runs into its neighbour even though
          // it is technically inside its box.
          px: GRID.namePadX,
          display: "flex",
          alignItems: twoLines ? "center" : "flex-start",
          justifyContent: "center",
          overflow: "hidden",
          // One line starts below the marks hanging into the band.
          ...(!twoLines && { pt: `${badgeDrop(GRID.identityIcon) + GRID.nameClear}px` }),
        }}
      >
        <Typography
          ref={nameRef}
          data-name
          variant="hint"
          // The theme maps `hint` to a <span>, and an inline box ignores
          // line-clamp (the browser resolves the display back to flow-root) —
          // the label then paints on one line, past the cell, while its BOX
          // still measures correctly. Render it as a div so the clamp applies.
          component="div"
          sx={{
            fontSize: GRID.nameFont,
            lineHeight: GRID.nameLineHeight,
            textAlign: "center",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            // Deprecated, yet `-webkit-line-clamp` needs it: no engine clamps without it.
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            // Lines break between words; only a word wider than the cell
            // breaks inside itself. A third line ends in "…" (the clamp).
            overflowWrap: "break-word",
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          {rosterShortName(row)}
        </Typography>
      </Box>
      {footer}
      {noted && <NoteDot />}
    </Stack>
  );
}
