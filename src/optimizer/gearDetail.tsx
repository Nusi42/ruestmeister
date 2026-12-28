// Result-screen gear surfaces (design, BACKLOG F1c): the SFC-style
// piece card (icon column with rarity frame + star row, wearer avatar below,
// aligned stat table right), the 3×3 mini gear map (Sets-cell hover + champ
// summary), and the champ summary popover with the right-click tag menu.
// Everything renders from the account store — no live-game reads. Every
// style value is a CONTROLS token (check:ui keeps this file at zero).

import { nameWithCopy } from "../copyMarks";
import { rarityName } from "../relics";
import { ChampFace } from "../champFaceParts";
import type { SavedGearOf } from "../champFacesContext";
import { useChampFaces } from "../champFacesContext";
import { memo, useEffect, useRef, useState, type HTMLAttributes, type Ref } from "react";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowUpwardRounded from "@mui/icons-material/ArrowUpwardRounded";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import type { HeroRow, RosterDamageRow, SfcPieceVerdict } from "../api";
import {
  ColorDot,
  CountBadge,
  CountCorner,
  FitName,
  hasSetIcon,
  HoverCard,
  IconLabel,
  MenuHint,
  MenuRow,
  PickMenuHeading,
  SetIcon,
  SlotIcon,
  StatGrid,
  SubmenuRow,
  ComparedValue,
  TagLine,
  TagMarks,
  teamGroupLabel,
  TRUNCATES,
  WRAP_TO_HOST,
  TruncatedText,
  Explainer,
  MeasuredHover,
  useInPlate,
  useCutText,
  IconLabelPlate,
  TipContent,
  useNowMs,
  markName,
  type MenuAt,
  RowMenu,
  rowMenuProps,
} from "../components";
import { TeamNameDialog } from "../teamNameDialog";
import { artifactIcon, fetchArtifactIcon, shippedGearArt } from "../icons";
import { UsageMark } from "../usageMark";
import { ChampAvatar, factionLabel, StarRow } from "../rosterPicker";
import {
  AffinityMark,
  ChampAura,
  ChampIdentityIcons,
  ChampIdentityLines,
  RoleMark,
  useHeroAuras,
} from "../champIdentity";
import { MasteriesBadge } from "./masteryTree";
import { useAppOptional } from "../state";
import {
  ANOM_STAT_COLORS,
  CONTROLS,
  DAMAGE_COLOR,
  EHP_COLOR,
  RARITY_COLORS,
  STAR_COLORS,
  STAT_COLORS,
  THEORYCRAFT_COLOR,
  NO_VALUE,
  TABULAR,
  PALETTE_VAR,
  withAlpha,
} from "../theme";
import { DamageValue, ROSTER_DAMAGE_TIP, type RosterDamageMap } from "./rosterDamage";
import {
  type AccountData,
  ANOM_LABELS,
  anomAxisHover,
  artifactRarityName,
  champDisplayName,
  currentTotals,
  DEF_AXIS,
  displayCombat,
  type EnemyConfig,
  fmtIgnoreDef,
  HP_AXIS,
  fmtAnomValue,
  fmtStatValue,
  glyphEnhanced,
  isAnomalousPiece,
  isReworkedPiece,
  PERCENT_AXES,
  scenarioEhp,
  wornAnomTotals,
  pieceIndex,
  pieceSource,
  savedPieceIndex,
  sheetEhp,
  teamStatPreview,
  ignoreDefWith,
  type TeamGearEntry,
  rosterRowOf,
  completedSets,
  setName,
  SLOT_IDS_DISPLAY,
  slotName,
  STAT_LABELS,
  inStatOrder,
  type UiChampion,
  type ShapeCeiling,
  type UiPiece,
  type UiAnomLine,
  type UiStatLine,
  visibleTagsOf,
  fmtShare,
  teamMenuRows,
  type Teams,
} from "./model";
import { MenuIcon } from "../menuIcons";

const { gapPx: GAP_PX, overflowChipPx: OVERFLOW_CHIP_PX } = CONTROLS.setsRow;
const G = CONTROLS.gearCard;
const M = CONTROLS.gearMini;

// ---------------------------------------------------------------------------
// shared formatting
// ---------------------------------------------------------------------------

/** Stat NAME of a line, with the % suffix for percent-rolls of flat axes. */
function lineName(l: UiStatLine): string {
  const pct = !l.flat && !PERCENT_AXES.has(l.stat);
  return `${STAT_LABELS[l.stat]}${pct ? "%" : ""}`;
}

/** Stat VALUE of a line ("12", "5.5%") — unsigned: every line is an addition,
 *  so a literal "+" is noise. */
function lineValue(l: { stat: number; flat: boolean; value: number }): string {
  return fmtShare(!l.flat || PERCENT_AXES.has(l.stat), l.value);
}

/** Display value of a line: the glyph share is listed in its own column
 *  (SFC gear-inspector semantics), so the shown number excludes it. */
function preGlyph(l: UiStatLine): { stat: number; flat: boolean; value: number } {
  return { stat: l.stat, flat: l.flat, value: l.value - l.glyph };
}

/** Glyph column text: always signed — the bonus sits ON TOP of the value,
 *  and it is the only place a "+" is drawn. */
function glyphText(l: UiStatLine): string {
  return `+${lineValue({ stat: l.stat, flat: l.flat, value: l.glyph })}`;
}

/** The fixed substat table columns: name · value · rolls · glyph. Every row
 *  is its own grid with these columns — the px widths keep rows (and cards)
 *  aligned while letting one row carry its own mythical accent. */
const SUB_LINE_SX = {
  display: "grid",
  // A card wider than its content spreads
  // the columns over it (a little each), never a blank right half.
  gridTemplateColumns: `minmax(${G.statName}px, 1.5fr) minmax(${G.statValue}px, 1fr) ${G.roll}px minmax(${G.glyphW}px, 1fr)`,
  // Tight: every column is sized to its own worst case, so the space BETWEEN
  // them is the only slack left — and a stat reads better beside its number
  // than a toolbar-width gap away from it. This is
  // what buys the card its narrower minimum.
  columnGap: CONTROLS.gap.wrap,
  alignItems: "center",
  px: G.mythPadX,
  // Fills its reserved track exactly: the mythical accent then rings the whole
  // row rather than a text-height band inside it.
  height: CONTROLS.fill,
} as const;

/** Mythical-substat accent (SFC grid inspector): red-tinted fill plus a crisp
 *  error ring. The ring is an INSET shadow, not a spread glow or an outline —
 *  the stat column hides its overflow, so a ring painted outside the row would
 *  be shaved off at the card edge. */
const MYTH_SX = {
  bgcolor: () => withAlpha(PALETTE_VAR.error, G.mythBgAlpha),
  boxShadow: () => `inset 0 0 0 ${G.mythRing}px ${PALETTE_VAR.error}`,
  borderRadius: G.mythRadius,
} as const;

/** The palette a piece's sellfile verdict paints in.
 *
 * One definition for the card WASH and the rule caption, so the colour and
 * the word can never disagree. A rescue gets its OWN colour: it is neither a
 * plain keep (the rules condemned the piece) nor a sell (it survives), and
 * painting it green would hide exactly the pieces worth a second look. */
function sfcPalette(v: { keep: boolean; safeguarded?: boolean }): "success" | "error" | "warning" {
  if (v.safeguarded) return "warning";
  return v.keep ? "success" : "error";
}

/** The caption's fallback word, for a rule the sellfile left unnamed. */
function sfcVerdictWord(v: { keep: boolean; matched: boolean; safeguarded?: boolean }): I18nKey {
  if (v.safeguarded) return "gearDetail.sfcSafeguarded";
  if (!v.matched) return "gearDetail.sfcUnmatched";
  return v.keep ? "gearDetail.sfcKeep" : "gearDetail.sfcSell";
}

/** The substat roll-count circle — ONE badge for classic and anomalous rows.
 *
 *  With `was` (a count this line USED to carry, lower than the current one),
 *  the badge marks the line that gained a roll and its hover names the move:
 *  which substat an upgrade fed is picked by the game at RANDOM, so it is only
 *  ever knowable after the fact, and this is where "after the fact" is shown.
 *  Same accent the card's other changed lines wear. */
function RollBadge({ rolls, was }: { rolls: number; was?: number }) {
  const t = useT();
  const gained = was != null && was < rolls;
  if (rolls <= 0) return <span />;
  const badge = (
    <Box
      sx={{
        width: G.roll,
        height: G.roll,
        borderRadius: CONTROLS.circle,
        border: CONTROLS.hairline,
        borderColor: gained ? "warning.main" : "text.secondary",
        display: "grid",
        placeItems: "center",
        fontSize: M.levelFont,
        color: gained ? "warning.main" : "text.secondary",
        // The gained badge carries the same weight the crafted lines do, so
        // the eye lands on it without the row changing size.
        ...(gained && { fontWeight: 700 }),
      }}
    >
      {rolls}
    </Box>
  );
  // The count alone cannot say what it MOVED FROM; the hover does, and only
  // when there is a move to name (an unchanged badge stays hoverless).
  return gained ? (
    <Explainer wrap tip={t("gearDetail.rollGained", { was, now: rolls })}>
      {badge}
    </Explainer>
  ) : (
    badge
  );
}

/**
 * A piece's real in-game art (the picture the game itself draws for that
 * set+slot).
 *
 * SHIPPED art first: the combinations are bounded, so they are committed as
 * assets and render instantly with no game running (`shippedGearArt`). The
 * live bridge lookup stays behind it for a combination we did not ship — a set
 * a game update added — and the set icon plus slot glyph remain the last
 * fallback for a piece neither answers for.
 */
function GearArt({
  piece,
  size,
}: {
  piece: Pick<UiPiece, "id" | "set" | "slot" | "requiredFaction">;
  size: number;
}) {
  const t = useT();
  // Held WITH the piece it was fetched for and read through that id, so a
  // reused slot whose new piece has no art falls back to the slot glyph in the
  // same render — never keeping the piece that was there before.
  const [resolved, setResolved] = useState<{ id: number; src: string } | null>(null);
  const shipped = shippedGearArt(piece);
  const src = shipped ?? (resolved?.id === piece.id ? resolved.src : artifactIcon(piece.id));
  useEffect(() => {
    // Nothing to ask for when the art already ships: this is the whole point
    // of committing it — no bridge round-trip, and none of the `/icon` cost on
    // the game's render thread.
    if (shipped) return;
    let alive = true;
    void fetchArtifactIcon(piece.id).then((uri) => {
      if (alive && uri) setResolved({ id: piece.id, src: uri });
    });
    return () => {
      alive = false;
    };
  }, [piece.id, shipped]);
  if (src) {
    return (
      <Box
        component="img"
        src={src}
        alt={slotName(piece.slot)}
        draggable={false}
        sx={{
          width: size,
          height: size,
          objectFit: "cover",
          borderRadius: CONTROLS.microRadius,
          userSelect: "none",
        }}
      />
    );
  }
  // Waiting for the real art (an asset-bundle fetch — slow on a fresh
  // client), the placeholder must tell pieces APART: inside a set group
  // every piece shares the set, so the set icon reads as "all the same".
  // The SLOT glyph is the distinguishing local
  // art, with the set icon tucked in a corner when the piece has one.
  return (
    <Box
      sx={{
        position: "relative",
        width: size,
        height: size,
        display: "grid",
        placeItems: "center",
        color: "text.secondary",
      }}
    >
      <SlotIcon name={slotName(piece.slot)} size={Math.round(size * G.placeholderSlotFrac)} />
      {piece.set !== 0 && hasSetIcon(piece.set) && (
        // Bottom LEFT: the piece's "+N" level badge owns the bottom-right
        // corner of this same box, and unbridged the art can stay a
        // placeholder for a long time — so the set cue would sit under the
        // badge exactly when it is the only thing identifying the piece.
        // A FLAT chip in the card's own colour:
        // the icon is small and often the only thing naming the piece, so it
        // gets an opaque ground and its full strength.
        <Box
          sx={{
            position: "absolute",
            left: 0,
            bottom: 0,
            display: "inline-flex",
            borderRadius: CONTROLS.microRadius,
            p: `${G.placeholderSetPad}px`,
            bgcolor: "background.paper",
          }}
        >
          <SetIcon
            setKindId={piece.set}
            label={setName(piece.set, t)}
            size={Math.round(size * G.placeholderSetFrac)}
          />
        </Box>
      )}
    </Box>
  );
}

/**
 * The chaos-ore mark: a piece whose substats the game reworked.
 *
 * Rides the icon box's TOP-RIGHT corner — the one corner no other cue claims
 * (top-left is the mini-map's state mark, bottom-right the level, bottom-left
 * the placeholder set icon). It sits BELOW the star row rather than flush with
 * the box top: the stars hang past that edge, and a sixth star reaches far
 * enough right to collide with a badge drawn there (`G.rework.top`).
 *
 * A circle among rounded rects, deliberately: this is a piece's HISTORY, not
 * a number read off it, and the shape says so before the glyph is legible.
 * There is nothing to count — the game reworks a piece at most once — so the
 * badge is presence alone, and it carries its OWN hover because the icon
 * box's tooltip would otherwise swallow it.
 *
 * Renders nothing for a piece chaos ore never touched.
 */
function ReworkBadge({
  piece,
  scale = 1,
  out = G.badgeOut,
}: {
  piece: Pick<UiPiece, "reworked">;
  scale?: number;
  /** How far the badge overhangs the box's right edge (px). The card has
   *  padding to overhang INTO; the mini-map's cells are 4px apart inside an
   *  `overflow: hidden` column, so it passes 0 and stays in its own cell. */
  out?: number;
}) {
  const t = useT();
  if (!isReworkedPiece(piece)) return null;
  const size = Math.round(G.rework.size * scale);
  return (
    <Box
      sx={{
        position: "absolute",
        // Offsets scale WITH the badge (StarRow's rule): a badge that doubles
        // while its offsets stay put walks off the corner it names.
        right: -Math.round(out * scale),
        top: Math.round(G.rework.top * scale),
        lineHeight: 0,
        // The icon box's own hover (a slot's `mark.tip`, the card's stat
        // plate) must survive the badge sitting on top of it — the glyph
        // below takes its pointers back so its OWN label still opens.
        pointerEvents: "none",
      }}
    >
      <IconLabel label={t("gearDetail.reworkedBadge")}>
        <Box
          component="span"
          aria-label={t("gearDetail.reworkedBadge")}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: size,
            height: size,
            borderRadius: G.rework.radius,
            // The level chip's own treatment, exactly: its ground, its ring
            // and its ink. The two are the same KIND
            // of thing — a small fact about the piece riding its own corner —
            // so a colour of its own would only claim a meaning it does not
            // have. The shape is what separates them.
            bgcolor: "background.paper",
            border: CONTROLS.hairline,
            borderColor: "divider",
            fontSize: Math.round(G.rework.font * scale),
            lineHeight: G.rework.lineHeight,
            color: "text.primary",
            userSelect: "none",
            pointerEvents: "auto",
          }}
        >
          ⟳
        </Box>
      </IconLabel>
    </Box>
  );
}

/**
 * Completed sets of a champion's worn gear — THE completion rule every
 * champion surface reads, and the only count `ignoreDefWith` accepts: worn
 * pieces ÷ pieces per completion, so a lone Savage piece grants nothing and
 * reports nothing. Scaling sets carry `pieces: 0` and therefore report worn
 * pieces, which is exactly how the solver's build rows report them.
 *
 * Biggest first (ties by set id) so the dominant set leads every listing.
 * Takes the piece INDEX — see `pieceIndex`.
 */
export function wornSetsIndexed(
  champ: UiChampion,
  pieceById: Map<number, UiPiece>,
): [number, number][] {
  // A champion that travelled in a team file wears no piece of this account:
  // her sets are the ones the file said (`UiChampion.wornSets`).
  return champ.wornSets ?? setsOfPieces(Object.values(champ.equipped), pieceById);
}

/** The completion rule on a bare piece LIST — what a preset snapshot (or any
 *  other non-worn assignment) reads; `wornSetsIndexed` is this over the
 *  equipped map. */
export function setsOfPieces(
  pieceIds: number[],
  pieceById: Map<number, UiPiece>,
): [number, number][] {
  const counts = new Map<number, number>();
  for (const id of pieceIds) {
    const p = pieceById.get(id);
    if (p && p.set !== 0) counts.set(p.set, (counts.get(p.set) ?? 0) + 1);
  }
  return completedSets(counts).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

/** THE SETS A TEAM'S SNAPSHOT PUT HER IN, spelled once: a member not on this
 *  account wears no piece of this vault, and one imported with a build to
 *  reach has none saved yet, so hers are the ones her file said
 *  (`TeamGearEntry.target`, `UiChampion.wornSets`); everybody else's are the
 *  saved pieces' — a sold one as last seen (`savedPieceIndex`). */
export function savedSetsOf(
  shown: UiChampion | null,
  entry: TeamGearEntry,
  pieceById: Map<number, UiPiece>,
): [number, number][] {
  return (
    entry.target?.wornSets ??
    shown?.wornSets ??
    setsOfPieces(Object.values(entry.gear), savedPieceIndex(entry, pieceById))
  );
}

/** `wornSetsIndexed` for a caller that holds the store and resolves ONE
 *  champion (a card, a hover, the current-gear row). */
export function wornSets(champ: UiChampion, data: AccountData): [number, number][] {
  return wornSetsIndexed(champ, pieceIndex(data.pieces));
}

// ---------------------------------------------------------------------------
// 3×3 mini gear map
// ---------------------------------------------------------------------------

/** Mark tones → the theme palette entries they read from. */
const MARK_COLOR = {
  good: "success.main",
  bad: "error.main",
  warn: "warning.main",
  info: "info.main",
} as const;

/** Per-slot annotation for the map: a marker glyph, a tint, and hover text. */
export type SlotMark = {
  /** Corner glyph — the slot's state at a glance (✓ moved, ✕ failed, …). */
  badge?: string;
  /** Theme colour key for the badge and the cell's frame. */
  tone?: keyof typeof MARK_COLOR;
  /** False: the tone colours the badge only, and the frame keeps the
   *  piece's rarity — for a list of pieces, where the rarity is what the
   *  reader scans for (the farm's gear lists). */
  frame?: false;
  /** Hover plate text — where the piece comes from, why it was refused. */
  tip?: string;
  /** Draw the cell as a pending change (dashed frame). */
  pending?: boolean;
};

/** The icon hover: it names the piece. Slot, set and rarity are the GAME'S
 *  own words; the sentence around them is ours, one whole key per shape (with
 *  a set or not, with a rarity or not) rather than four fragments joined. */
export function pieceTip(
  t: TranslateFn,
  piece: Pick<UiPiece, "set" | "slot" | "rarity" | "level">,
  note = "",
): string {
  const rarity = artifactRarityName(piece.rarity);
  return t(
    piece.set !== 0
      ? rarity
        ? "gearDetail.iconTipSetRarity"
        : "gearDetail.iconTipSet"
      : rarity
        ? "gearDetail.iconTipRarity"
        : "gearDetail.iconTip",
    {
      slot: slotName(piece.slot),
      set: piece.set !== 0 ? setName(piece.set, t) : "",
      level: piece.level,
      note,
      rarity: rarity ? rarityName(t, rarity) : "",
    },
  );
}

/** The look of a piece a thumb draws: what a line of the farm's What happened
 *  keeps of a piece is enough, the rest marks the frame where it is known. */
export type PieceLook = Pick<
  UiPiece,
  "id" | "set" | "slot" | "rank" | "rarity" | "level" | "ascendLevel" | "requiredFaction"
> &
  Partial<Pick<UiPiece, "anomalous" | "reworked">>;

/** One piece at thumb size, as a cell of `GearMiniMap` draws it: the art in
 *  its rarity frame, the star row, the level in the corner. No piece: the
 *  slot's glyph, dimmed. */
export function PieceThumb({
  slot,
  piece: p,
  mark,
  lit = null,
  scale = 1,
  ...anchor
}: {
  slot: number;
  piece: PieceLook | undefined;
  mark?: SlotMark;
  lit?: boolean | null;
  scale?: number;
  /** A hover wrapped around the thumb anchors on its box. */
  ref?: Ref<HTMLDivElement>;
} & Omit<HTMLAttributes<HTMLDivElement>, "slot">) {
  const cell = Math.round(M.cell * scale);
  const art = Math.round(M.art * scale);
  // The piece card's own frame vocabulary, at map size: rarity colours
  // the border, an anomalous piece dashes it, rank and ascension ride
  // the star row — a mark or a spotlight still
  // wins the frame, because it is a state the reader is looking for.
  const rarity = p ? artifactRarityName(p.rarity) : null;
  const frame = (rarity && RARITY_COLORS[rarity]) || "divider";
  return (
    <Box
      {...anchor}
      sx={{
        position: "relative",
        width: cell,
        height: cell,
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderStyle:
          mark?.pending || (p?.anomalous && isAnomalousPiece({ anomalous: p.anomalous }))
            ? "dashed"
            : "solid",
        borderColor:
          lit === true
            ? "primary.main"
            : mark?.tone && mark.frame !== false
              ? MARK_COLOR[mark.tone]
              : frame,
        display: "grid",
        placeItems: "center",
        color: "text.secondary",
        opacity: lit === false || !p ? 0.35 : 1,
      }}
    >
      {p ? <GearArt piece={p} size={art} /> : <SlotIcon name={slotName(slot)} size={art} />}
      {p && (
        <StarRow
          count={p.rank}
          ascended={Math.min(p.rank, p.ascendLevel)}
          size={Math.round(M.starFont * scale)}
        />
      )}
      {/* A battle's piece states no level (`UNKNOWN_LEVEL`, −1): no badge
          rather than a wrong one. */}
      {p && p.level >= 0 && (
        <Typography
          component="span"
          sx={{
            position: "absolute",
            right: 0,
            bottom: 0,
            fontSize: Math.round(M.levelFont * scale),
            ...TABULAR,
            bgcolor: "background.paper",
            borderRadius: CONTROLS.microRadius,
            px: G.levelPadX,
            color: "text.primary",
          }}
        >
          {p.level}
        </Typography>
      )}
      {mark?.badge && (
        <Typography
          component="span"
          sx={{
            position: "absolute",
            left: 0,
            top: 0,
            // A state marker has to READ at cell size — the level badge
            // can be small because it is a number you look up, this is a
            // glyph you take in at a glance.
            fontSize: Math.round(M.levelFont * scale * 1.3),
            fontWeight: 700,
            lineHeight: G.markLineHeight,
            bgcolor: "background.paper",
            borderRadius: CONTROLS.microRadius,
            px: G.levelPadX,
            color: mark.tone ? MARK_COLOR[mark.tone] : "text.primary",
          }}
        >
          {mark.badge}
        </Typography>
      )}
      {p?.reworked != null && (
        <ReworkBadge piece={{ reworked: p.reworked }} scale={scale} out={0} />
      )}
    </Box>
  );
}

/**
 * The gear layout at a glance: cells in the in-game 3×3 arrangement (Weapon
 * Helmet Shield / Gauntlets Chestplate Boots / Ring Amulet Banner), each the
 * piece's set art with a corner level badge. Accessories (setless) show the
 * slot glyph; slots without a piece render dimmed and empty.
 *
 * `marks` annotates individual slots (the equip flow marks what moves and what
 * landed); `scale` enlarges the cells where the gear IS the subject rather than
 * a thumbnail. Both are optional — the plain call stays a compact overview.
 *
 * `highlight` spotlights a slot subset (a preset card pointing at what one
 * gear holder covers): listed slots get the primary frame, the rest dim to
 * the empty-cell level. Null/absent = no spotlight.
 *
 * Takes the piece INDEX (`pieceIndex`), never the raw list — a find per cell
 * over a 10k-piece vault is what made big surfaces quadratic.
 */
export function GearMiniMap({
  pieceById,
  pieceIds,
  marks,
  highlight,
  scale = 1,
}: {
  pieceById: Map<number, UiPiece>;
  pieceIds: number[];
  marks?: Map<number, SlotMark>;
  highlight?: ReadonlySet<number> | null;
  scale?: number;
}) {
  const bySlot = new Map<number, UiPiece>();
  for (const id of pieceIds) {
    const p = pieceById.get(id);
    if (p) bySlot.set(p.slot, p);
  }
  const cell = Math.round(M.cell * scale);
  return (
    <Box
      // The specs' handle on a card's gear column.
      data-gear-map=""
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(3, ${cell}px)`,
        gap: M.gap,
        // The star rows overhang each cell's top edge (absolute, negative
        // top) — reserve that inside the map, or the first row's stars paint
        // over whatever sits above (the champ-grid cell's lesson).
        pt: `${Math.round(M.starPad * scale)}px`,
      }}
    >
      {SLOT_IDS_DISPLAY.map((slot) => {
        const mark = marks?.get(slot);
        const lit = highlight != null && highlight.size > 0 ? highlight.has(slot) : null;
        const cellBox = (
          <PieceThumb
            key={slot}
            slot={slot}
            piece={bySlot.get(slot)}
            mark={mark}
            lit={lit}
            scale={scale}
          />
        );
        return mark?.tip ? (
          <Explainer key={slot} tip={mark.tip} placement="top">
            {cellBox}
          </Explainer>
        ) : (
          cellBox
        );
      })}
    </Box>
  );
}

/** Vertical set legend — one line per set, icon first, so it reads as the
 *  key to the 3×3 map above it (never a single joined text line). */
export function SetLegend({
  sets,
  oneLine = false,
}: {
  sets: [number, number][];
  /** For a host whose HEIGHT is fixed (the champion card, where the aura
   *  holds the column's foot): one line per set, the name truncated — and
   *  when even those rows do not fit, the rows that do are followed by ONE
   *  last row carrying the rest as bare icons and a "+N" (the sets give way, the aura never does). Measured, the
   *  `SetsCell` way — there is no render-time answer to "how many fit".
   *  Off, a long name wraps and every set has its row. */
  oneLine?: boolean;
}) {
  const t = useT();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(sets.length);
  useEffect(() => {
    if (!oneLine) return;
    const el = listRef.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const measure = () => {
      // The room is the host's box — the flex child the column hands the
      // spare height to, clipped (`overflow: hidden`) rather than grown.
      const room = host.clientHeight;
      if (room <= 0) return;
      const rows = (Array.from(el.children) as HTMLElement[]).filter((r) => r.offsetHeight > 0);
      if (rows.length === 0) return;
      const rowH = rows[0].offsetHeight;
      // The pitch from two LAID-OUT rows, so the gap is measured, not
      // assumed; with one row visible the gap is the Stack's own spacing.
      const pitch = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : rowH + GAP_PX;
      // n rows occupy (n-1)*pitch + rowH.
      const all = Math.floor((room - rowH) / pitch) + 1;
      // Never an empty legend: one row — the rest-as-icons row — at least.
      setFits(Math.max(1, Math.min(sets.length, all)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(host);
    return () => ro.disconnect();
    // `sets` is rebuilt per render by the callers; the measure reads the
    // DOM and cares only how many rows there are (see `SetsCell`).
  }, [oneLine, sets.length]);
  if (sets.length === 0) return null;
  // All rows shown, or the rows that fit LESS ONE — that last slot carries
  // the rest as icons.
  const shown = !oneLine || fits >= sets.length ? sets.length : Math.max(0, fits - 1);
  const rest = sets.slice(shown);
  return (
    <Stack ref={listRef} spacing={CONTROLS.gap.wrap}>
      {sets.map(([set, n], i) => (
        <Stack
          key={set}
          direction="row"
          spacing={CONTROLS.gap.toolbar}
          sx={{
            alignItems: "center",
            ...(oneLine ? TRUNCATES : {}),
            // Hidden rows keep their place in the DOM (`display: none`), so
            // the measure never removes its own input and cannot oscillate.
            display: i < shown ? "flex" : "none",
          }}
        >
          <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
            <SetIcon setKindId={set} label={setName(set, t)} />
          </Box>
          {/* Non-breaking space: when a long name wraps (the legend may sit
              in a map-width column), the count stays glued to its last word
              rather than dropping to a line of its own. */}
          {/* Only a one-line legend cuts; one that wraps never arms the hover. */}
          <MeasuredHover label={`${setName(set, t)}${n > 1 ? `\u00A0×${n}` : ""}`}>
            {(ref) => (
              <Typography
                ref={ref}
                variant="tint"
                noWrap={oneLine}
                sx={oneLine ? TRUNCATES : undefined}
              >
                {setName(set, t)}
                {n > 1 ? `\u00A0×${n}` : ""}
              </Typography>
            )}
          </MeasuredHover>
        </Stack>
      ))}
      {rest.length > 0 && (
        // The sets that lost their row: bare icons (each still named on its
        // hover), then how many they are — a row that never grows.
        <Stack
          direction="row"
          spacing={CONTROLS.gap.wrap}
          sx={{ alignItems: "center", flexWrap: "nowrap", overflow: "hidden" }}
        >
          {rest.map(([set, n]) => (
            <Box key={set} sx={{ flexShrink: 0, lineHeight: 0 }}>
              <SetIcon setKindId={set} label={setName(set, t)} count={n} />
            </Box>
          ))}
          <Box sx={{ flexShrink: 0 }}>
            <CountBadge label={`+${rest.length}`} />
          </Box>
        </Stack>
      )}
    </Stack>
  );
}

/**
 * The Sets-column cell: the set-icon row, with the 3×3 map (+ its set
 * legend) on hover — build rows and the current-gear row share it.
 */
export function SetsCell({
  sets,
  pieceIds,
  data,
  pieceById,
  empty,
}: {
  sets: [number, number][];
  pieceIds: number[];
  /** Where the pieces are looked up for the hover's map — the account's
   *  vault, or `pieceById` for pieces the account does not hold (a battle's
   *  build, the enemy's included). */
  data?: AccountData;
  pieceById?: Map<number, UiPiece>;
  /** The slots nothing is worn in. Given, the row ends with the piece
   *  map's own empty-slot glyph and their count; omitted, nothing. */
  empty?: number[];
}) {
  const t = useT();
  // How many set icons fit on the one row. What does not fit is said
  // OUTRIGHT, as a "+N" chip in their place — a fade
  // only hinted that something was missing, and never how much.
  //
  // Every icon is always RENDERED; the ones past the fit are hidden with
  // `display: none`. That keeps the measurement stable — a measure that
  // removed children would change its own input and could oscillate — while
  // the chip still tells the truth about the count. There is no render-time
  // answer to "how many fit", so it is measured, per the same
  // ResizeObserver pattern the champ table uses.
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(sets.length);
  useEffect(() => {
    const el = rowRef.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const measure = () => {
      // The room is the cell's CONTENT box: `clientWidth` still includes the
      // cell's own left/right padding, and counting that as usable made the
      // row trim while visibly empty space remained.
      const cs = getComputedStyle(host);
      const room =
        host.clientWidth - parseFloat(cs.paddingLeft || "0") - parseFloat(cs.paddingRight || "0");
      // Nothing laid out yet (a table still settling its column widths):
      // measuring against ~0 would hide everything and, because the hidden
      // children then stop contributing resizes, never recover. Leave the
      // row whole and wait for the observer to fire on a real width.
      if (room <= 0) return;
      const kids = (Array.from(el.children) as HTMLElement[]).filter(
        (k) => k.dataset.setIcon != null,
      );
      // The empty-slot mark always shows: its width (and a gap) comes off
      // the room before any set icon is fitted.
      const markEl = (Array.from(el.children) as HTMLElement[]).find(
        (k) => k.dataset.emptySlots != null,
      );
      const markW = markEl ? markEl.offsetWidth + GAP_PX : 0;
      // Widths come from the LAID-OUT children, so a wider count badge
      // (a two-digit "×12") is accounted for without hard-coding a size.
      // `display:none` siblings report 0, so a hidden tail is re-measured
      // from the visible ones — every icon in this row is the same width.
      const iconW = Math.max(...kids.map((k) => k.offsetWidth), 0);
      if (iconW <= 0) return;
      // The chip's REAL width when it is on screen — reserving a guessed
      // constant over-reserved and cost an icon. Falls back to the token
      // only for the first pass, when no chip is rendered yet.
      const chipEl = (Array.from(el.children) as HTMLElement[]).find(
        (k) => k.dataset.setIcon == null && k.dataset.emptySlots == null,
      );
      const chipW = chipEl?.offsetWidth || OVERFLOW_CHIP_PX;
      // n icons occupy n*icon + (n-1)*gap, so the room for n is
      // room + gap >= n*(icon + gap). Charging a gap for the FIRST icon too
      // cost a whole icon of width and left the row visibly short.
      const all = Math.floor((room - markW + GAP_PX) / (iconW + GAP_PX));
      if (all >= kids.length) {
        setFits(kids.length);
        return;
      }
      // They do not all fit, so the row must also carry the "+N" chip, which
      // costs its own width plus the gap before it.
      const withChip = Math.floor((room - markW - chipW) / (iconW + GAP_PX));
      // Never render an empty row: one icon plus the chip beats "+6" alone.
      setFits(Math.max(1, withChip));
    };
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- measures the DOM after commit
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(host);
    return () => ro.disconnect();
    // `sets` is rebuilt on every render by the callers (`wornSets(...)`,
    // `b.sets`), so depending on the ARRAY would tear down and rebuild the
    // observer on every render — including the ones this effect's own
    // `setFits` causes. The measure reads the DOM, never `sets`; the only
    // thing about the prop it cares about is how many icons there are.
  }, [sets.length]);

  const shown = Math.min(fits, sets.length);
  const hidden = sets.length - shown;
  // Said in the piece map's hover (below), which already outlines the empty
  // slots; the mark itself carries it as its name only, so hovering it opens
  // ONE panel rather than a plate on top of the map.
  const emptyText =
    empty && empty.length > 0
      ? t("gearDetail.emptySlots", {
          count: empty.length,
          slots: empty.map(slotName).join(", "),
        })
      : null;
  const emptyMark =
    empty && empty.length > 0 ? (
      <Box
        component="span"
        role="img"
        aria-label={emptyText ?? undefined}
        data-empty-slots=""
        sx={{ display: "inline-flex", flex: "0 0 auto", color: "text.secondary" }}
      >
        <CountCorner count={empty.length}>
          <SlotIcon name={slotName(empty[0]!)} size={CONTROLS.gearIcon.set} />
        </CountCorner>
      </Box>
    ) : null;
  const icons =
    sets.length === 0 && !emptyMark ? (
      <Typography component="span" variant="label">
        {NO_VALUE}
      </Typography>
    ) : (
      // ONE row. It used to wrap, which kept a
      // many-set build inside its column but let a single row grow two or
      // three lines tall and shove the whole table down. Nothing is lost to
      // the trim: every set, with its count and its name, is in the hover
      // panel below — which is what "+N" points to.
      <Stack
        ref={rowRef}
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{
          alignItems: "center",
          display: "inline-flex",
          flexWrap: "nowrap",
          maxWidth: "100%",
        }}
      >
        {/* The multiplicity rides the icon's own corner (`count`), so each
            set is ONE self-contained mark — no stray numbers between icons,
            and the row fits more of them before it has to trim. */}
        {sets.map(([set, n], i) => (
          <Box
            key={set}
            component="span"
            data-set-icon=""
            sx={{
              display: i < shown ? "inline-flex" : "none",
              flex: "0 0 auto",
            }}
          >
            <SetIcon setKindId={set} count={n} />
          </Box>
        ))}
        {/* `flex: 0 0 auto`: in a `nowrap` row clamped to the cell, the chip
            is the only child that could absorb the overflow's shrink, and a
            squashed "+12" is worse than a row one icon shorter. */}
        {hidden > 0 && (
          <Box component="span" sx={{ display: "inline-flex", flex: "0 0 auto" }}>
            <CountBadge label={`+${hidden}`} />
          </Box>
        )}
        {emptyMark}
      </Stack>
    );
  if (pieceIds.length === 0) return icons;
  // Indexed only for a row that has pieces to map — never per empty row.
  const lookup = pieceById ?? (data ? pieceIndex(data.pieces) : null);
  if (!lookup) return icons;
  // The 3×3 map is a rich preview — it pops out as a PANEL (HoverCard),
  // not a tooltip plate. Hover-mounted, so indexing the vault here happens
  // once per opened preview, not per row. With the row now trimmed, this is
  // also where a build's FULL set list lives.
  return (
    <HoverCard
      content={
        <Stack spacing={CONTROLS.gap.toolbar}>
          <GearMiniMap pieceById={lookup} pieceIds={pieceIds} />
          <SetLegend sets={sets} />
          {emptyText && <Typography variant="hint">{emptyText}</Typography>}
        </Stack>
      }
    >
      {icons}
    </HoverCard>
  );
}

// ---------------------------------------------------------------------------
// champ summary popover (wearer-avatar hover)
// ---------------------------------------------------------------------------

/** A champion's IDENTITY HALF: her portrait, the affinity + name line (with
 *  the relic/blessing/mastery cluster when the host can be hovered), and the
 *  level · faction line with her tags right-aligned on it.
 *
 *  THE definition, because two very different surfaces draw exactly this and
 *  a second copy would let them drift: the champion card / hover plate
 *  (`ChampSummary`, which adds the gear map and stat column under it) and the
 *  batch equip dialog's per-member card, which wants the identity and nothing
 *  else — the full card is 312×378 and carries a stat column an equip walk has
 *  no use for.
 *
 *  It contributes no width of its own (`WRAP_TO_HOST` on both lines): the host
 *  sets the width and the name gives way, so a long name or a fourth tag can
 *  neither widen a hover plate nor push a fixed card's body. */
export function ChampIdentityRow({
  champ,
  data,
  heroOf,
  identity = "lines",
  fit = false,
}: {
  champ: UiChampion;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Where relic / blessing / mastery are drawn — see [`ChampSummary`]. */
  identity?: "lines" | "icons";
  /** The two lines COUNT toward the host's width: a card with no gear
   *  column is as wide as its name line or its stats, whichever is wider.
   * Otherwise they take none (`WRAP_TO_HOST`). */
  fit?: boolean;
}) {
  const wrap = fit ? {} : WRAP_TO_HOST;
  const t = useT();
  const nowMs = useNowMs();
  const row = rosterRowOf(champ, heroOf);
  // Visible tags only — a hidden tag is off every champion surface
  // (same rule as the roster's marks); the tag itself is kept.
  const tags = visibleTagsOf(data.tags, "champions", champ.id);
  // The level line never gives way (`flexShrink: 0`), so it is never cut —
  // in a row, a card or a hover plate alike; the NAME and the TAGS beside it
  // are what wrap inside a plate (`FitName`, `TagLine`).
  const levelLine = t("gearDetail.levelAndFaction", {
    level: row.level,
    faction: row.faction ? factionLabel(row.faction) : NO_VALUE,
  });
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
      {/* Her current state: inside a hover plate this opens nothing
          (`inPlate`); in a laid-out card that shows saved gear, the face
          is where the current state is read. */}
      <ChampFace champ={champ} name={row.name ?? ""} source={{ k: "copy", heroId: champ.id }}>
        <ChampAvatar champ={row} size={CONTROLS.avatar.table} stars />
      </ChampFace>
      {/* The text column takes the rest of the row: the tags on the
          level line below are right-aligned against ITS edge. */}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {/* Affinity and role lead the name line — the two identity facts the
            avatar itself does not carry (rarity is its frame, stars its
            row). The role is named on hover: its glyph is ours, not the
            game's, so it cannot be assumed known. */}
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", ...wrap }}>
          {row.affinity && <AffinityMark affinity={row.affinity} />}
          <RoleMark role={row.role} label />
          <FitName
            name={nameWithCopy(row.name ?? t("champion.unnamed", { id: row.typeId }), row)}
            short={row.shortName && nameWithCopy(row.shortName, row)}
            suffix={row.empower > 0 ? ` +${row.empower}` : ""}
            // Fills the line, so the icon cluster after it sits at the
            // card's edge whatever the name's length. (Not `ml: auto` on
            // the cluster: the Stack's own spacing margin outranks it.)
            sx={{ fontWeight: 600, flex: 1 }}
          />
          {/* Relic · blessing · mastery ride the NAME line here — WHICH copy
              of a champion this is, is part of reading one. Right-aligned and
              never clipped: the cluster does not shrink, the name gives way. */}
          {identity === "icons" && (
            <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
              <ChampIdentityIcons
                champ={champ}
                mastery={<MasteriesBadge masteryIds={champ.masteryIds ?? []} />}
              />
            </Box>
          )}
        </Stack>
        {/* Level · faction on the left, her tags on the RIGHT of the same
            line — one line, never two: the tag text truncates rather than
            wrapping. The level text never gives way; the tags do. */}
        <Stack
          direction="row"
          spacing={CONTROLS.gap.toolbar}
          sx={{ alignItems: "center", justifyContent: "space-between", ...wrap }}
        >
          {/* One whole key, placeholders for the two values — the level
              label and the faction can be reordered by a translator. */}
          {/* When she was last in a recorded battle sits right after the
              level, on the one line every own-champion card draws — card,
              hover plate, Teams and Battle cards alike.
              Fixed width, so the tags are what give way. */}
          <Stack
            direction="row"
            spacing={CONTROLS.gap.toolbar}
            sx={{ alignItems: "center", flexShrink: 0 }}
          >
            <MeasuredHover label={levelLine}>
              {(ref) => (
                <Typography ref={ref} variant="tint" noWrap sx={{ flexShrink: 0 }}>
                  {levelLine}
                </Typography>
              )}
            </MeasuredHover>
            {/* Ours only: an enemy's card (a battle's, no roster id) was
                never "used" by this account, so "never" would be a lie. */}
            {data.champions.some((c) => c.id === champ.id) && (
              <UsageMark
                entry={data.usage.champions.get(champ.id)}
                nowMs={nowMs}
                data={data}
                heroOf={heroOf}
                withWearer={false}
              />
            )}
          </Stack>
          <TagLine tags={tags} />
        </Stack>
      </Box>
    </Stack>
  );
}

/** Compact champion summary: identity (rarity = avatar border, never text),
 *  their own worn gear as the 3×3 map, captured totals, set combination and
 *  tags — all offline from the store. Shared by the gear cards'
 *  wearer avatar and the roster grid's portraits, so a champion reads the
 *  same wherever you hover one. */
export function ChampSummary({
  champ,
  data,
  heroOf,
  rosterDamage,
  pieceById: pieceByIdProp,
  here,
  saved,
  identity = "lines",
  gear = true,
}: {
  champ: UiChampion;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The roster-wide best-skill damage map (`useRosterDamage`), PASSED IN:
   *  this panel is hover-mounted, so it must never own that fetch — one
   *  sweep per hover is exactly what the cache exists to prevent. Absent =
   *  the host does not offer the number, and the row simply isn't drawn. */
  rosterDamage?: RosterDamageMap | null;
  /** The vault by id, from a host that already holds one — the roster's
   *  card grid, which would otherwise index the whole vault once per card
   *  per render. Absent (the hover plates), the summary indexes it itself:
   *  once per opened plate is fine; once per card per scroll event was the
   *  stutter. */
  pieceById?: Map<number, UiPiece>;
  /** A SECOND stat column — what the same champion reads as HERE, at the
   *  place the host is looking at (the Battle page, for the stage the game's
   *  picker holds).
   *
   *  `plus` is per-axis ADDENDS, not finished totals: the host says what to
   *  add and this card owns the arithmetic and the formatting, so the two
   *  columns cannot disagree about what a stat is. It is the place's
   *  Observatory bonus row (`contextSheetBonus`); `ignoreDef` the same row's
   *  addend on her own Ignore DEF (`contextIgnoreDef`), the one area track
   *  with no sheet axis.
   *
   *  `enemy` is who she fights there, as the Enemy card fills for a place
   *  (`applyStagePick`: the hardest of each stat across everyone on the
   *  stage), so eHP reads the solver's own number for this fight rather than
   *  the Settings attacker; null where the place resolves to no line-up.
   *  `damage` is her best skill against that enemy with the bonuses folded in
   *  — undefined while the host's sweep is in flight, null where it could not
   *  read her (eHP and Damage for the place, not the
   *  defaults).
   *
   *  A second cell says only what HERE changes: one that would repeat the
   *  first column at display precision stays blank (same call), so the eye
   *  lands on the numbers the place moves. `StatGrid` still gets a second
   *  value on every row — a blank is a value.
   *
   *  WHAT the column is stays the HOST's to say, above the cards: this box is
   *  fixed and clipped (`CONTROLS.champCard`, measured to the pixel against
   *  the stat column), so a heading inside it would push content out the
   *  bottom. */
  here?: {
    plus: number[];
    ignoreDef: number;
    enemy: EnemyConfig | null;
    damage?: RosterDamageRow | null;
  } | null;
  /** THE SAVED GEAR a team keeps for her, where the
   *  host knows which team's gear is in play — a Grim Forest or Arena step
   *  that equips it, a team's own faces. The map and the sets then show that
   *  gear, and the stats gain the Teams card's Saved column, toned by which
   *  way each value moves. Never together with `here`: a card answers one
   *  second question. */
  saved?: SavedGearOf | null;
  /** WHERE relic / blessing / mastery are drawn — the same three facts, two
   *  placements:
   *
   *  "lines" (the hover plate's own) spells each one out under the body,
   *  because a plate cannot itself be hovered — there is nowhere else for
   *  the names to go.
   *
   *  "icons" puts the cluster beside the NAME, named on hover, the way the
   *  Teams member card has always drawn it. A card
   *  laid out on a page can be hovered, so the words belong on the hover and
   *  the card keeps its height for the champion. */
  identity?: "lines" | "icons";
  /** False = she can wear none here (a champion kind): no gear column at
   *  all, whatever `identity` says. */
  gear?: boolean;
}) {
  const t = useT();
  const totals = currentTotals(champ);
  // The host's index where it has one; otherwise this is hover-mounted
  // content, and one vault indexing per opened plate is fine. The map
  // below shares it either way.
  const pieceById = pieceByIdProp ?? pieceIndex(data.pieces);
  const sets = wornSetsIndexed(champ, pieceById);
  // eHP + her own Ignore DEF, read against the attacker Settings names — the
  // panel has no Scenario of its own.
  // OPTIONAL: this card is also drawn on the detached stage a picture is
  // rasterized from, which has no app provider (see `useAppOptional`). No app
  // reads the same as a config that has not loaded — the default below.
  const config = useAppOptional()?.config;
  const assumedIgnoreDef = config?.stats?.assumed_ignore_def ?? 0;
  const derived = displayCombat(champ, sets, assumedIgnoreDef);
  // The saved column: the Teams card's own reading (`teamStatPreview`), the
  // map and the sets as the team saved them (`savedPieceIndex`).
  const savedPieces = saved ? savedPieceIndex(saved.entry, pieceById) : null;
  const savedSets = saved ? savedSetsOf(champ, saved.entry, pieceById) : null;
  const preview = saved ? teamStatPreview(champ, saved.entry, pieceById) : null;
  const shownGear = Object.values(saved ? saved.entry.gear : champ.equipped);
  // WHAT THE GEAR COLUMN SHOWS: pieces → the map;
  // sets but no pieces (a battle that logged only its sets) → the map with
  // empty slots and the sets under it; neither → no column at all, and the
  // card takes only the width it needs. A logged piece carries a NEGATIVE id
  // (`battleGear`: -slot), so "any piece" is `!== 0`, never `> 0`. The
  // laid-out card ("icons") keeps its map either way — its geometry is fixed.
  const gearShown =
    gear && (shownGear.some((id) => id !== 0) || sets.length > 0 || identity === "icons");
  /** A row's two cells in saved mode: SAVED | NOW, saved first — beside the
   *  map, which shows the saved gear — each toned against the other
   *  (`ComparedValue`). */
  const pair = (now: number, was: number, fmt: (v: number) => string) => ({
    value: <ComparedValue value={was} other={now} fmt={fmt} />,
    value2: <ComparedValue value={now} other={was} fmt={fmt} />,
  });
  const auras = useHeroAuras([champ.typeId]);
  // The second column, where a host offers one: the same sheet with its
  // addends folded in. Computed HERE so both columns read one definition of a
  // stat — and eHP is RECOMPUTED off the bonused HP/DEF, in the fight the
  // place's enemy makes of it (its Ignore DEF, its kind's damage-taken fold
  // on her anomalous substats), exactly as the Stats tab reads Current.
  const bonused = here && totals ? totals.map((v, axis) => v + (here.plus[axis] ?? 0)) : null;
  const hereEhp =
    bonused && here?.enemy
      ? scenarioEhp(
          { enemy: here.enemy },
          bonused[HP_AXIS] ?? 0,
          bonused[DEF_AXIS] ?? 0,
          wornAnomTotals(data, champ, pieceById),
        )
      : null;
  /** A second cell: blank where it would only repeat the first. */
  const changed = (was: string, now: string | null, tip?: string) => {
    if (now == null || now === was) return null;
    const cell = (
      <Typography variant="label" sx={{ color: "primary.main" }}>
        {now}
      </Typography>
    );
    return (
      <Explainer wrap tip={tip}>
        {cell}
      </Explainer>
    );
  };
  return (
    // Full height: inside the fixed card the body row below is bound to
    // the box (the legend then shrinks against it); on a hover plate the
    // host is as tall as its content and this resolves to auto.
    <Stack
      spacing={CONTROLS.gap.toolbar}
      sx={{ height: "100%", minWidth: gearShown ? CONTROLS.champCard.bodyMinW : undefined }}
    >
      <ChampIdentityRow
        champ={champ}
        data={data}
        heroOf={heroOf}
        identity={identity}
        fit={!gearShown}
      />
      {saved?.team != null && (
        <TruncatedText
          variant="hint"
          component="div"
          text={t("champCard.savedGearOf", { team: markName(saved.team) })}
        />
      )}
      {/* `stretch`: the map column is as tall as the stat column, so the
          aura at its foot sits on the card's bottom line. */}
      {/* NO GEAR, NO GEAR COLUMN: the stats take the
          width and her aura follows under them. */}
      <Stack
        direction={gearShown ? "row" : "column-reverse"}
        spacing={CONTROLS.gap.section}
        sx={{ alignItems: "stretch", flex: 1, minHeight: 0 }}
      >
        {/* The legend sits DIRECTLY under the map it is the key to — not
            below the whole row, where the taller stat column left it
            floating — and her own aura shares that
            cell with the sets, BOTTOM-aligned: it is
            the more important of the two, so it holds the foot of the
            column and the legend takes what is left between the map and it,
            clipped when there is not enough (in the fixed card the legend
            reads one line per set, truncated, so six sets still fit above
            a two-line aura; on a hover plate — as tall as its content — a
            name wraps and nothing is ever clipped).

            The column takes whatever width the stats leave: in the fixed
            card that pushes the single-value stat grid to the RIGHT edge
            (the Teams card's now | saved grid reaches it by having two
            value columns; this one has one, and used to float mid-card),
            while on a hover plate — whose width is intrinsic — it stays the
            map's width. The legend and the aura contribute no width
            themselves (`WRAP_TO_HOST`), so a long set name or aura wraps to
            more lines instead of widening the plate or pushing the stats. */}
        <Stack spacing={CONTROLS.gap.wrap} sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {gearShown && <GearMiniMap pieceById={savedPieces ?? pieceById} pieceIds={shownGear} />}
          {/* The legend's box takes ALL the spare height (`flex: 1`) — that is
              what pushes the aura to the foot — and clips rather than grows. */}
          <Box sx={{ flex: 1, minHeight: 0, overflow: "hidden", ...WRAP_TO_HOST }}>
            {gearShown && <SetLegend sets={savedSets ?? sets} oneLine={identity === "icons"} />}
          </Box>
          {/* Her own aura: a fact of her TYPE like a blessing is a fact of
              her copy. The fetch is session-cached by type id
              (`useHeroAuras`), so a hover costs nothing after the first one
              of that champion. */}
          <Box sx={{ flexShrink: 0, ...WRAP_TO_HOST }}>
            <ChampAura base={auras.get(champ.typeId)} factionName={factionLabel} />
          </Box>
        </Stack>
        {totals ? (
          <StatGrid
            heads={preview ? [t("teams.colSaved"), t("teams.colNow")] : undefined}
            rows={[
              ...inStatOrder(totals).map(([axis, v]) => ({
                key: String(axis),
                label: (
                  <Box component="span" sx={{ color: STAT_COLORS[axis] }}>
                    {STAT_LABELS[axis]}
                  </Box>
                ),
                value: <Typography variant="label">{fmtStatValue(axis, v)}</Typography>,
                ...(here &&
                  bonused && {
                    value2: changed(fmtStatValue(axis, v), fmtStatValue(axis, bonused[axis])),
                  }),
                ...(preview && pair(v, preview.saved[axis], (x) => fmtStatValue(axis, x))),
              })),
              // The two DERIVED numbers, beside the raw sheet wherever stats
              // are shown. eHP reads against the
              // attacker Settings names — see `displayCombat`.
              {
                key: "ehp",
                label: (
                  <Box component="span" sx={{ color: EHP_COLOR }}>
                    {t(assumedIgnoreDef > 0 ? "gearDetail.ehpAssumed" : "gearDetail.ehp")}
                  </Box>
                ),
                value: (
                  <Typography variant="label">
                    {derived.ehp == null ? NO_VALUE : fmtStatValue(HP_AXIS, derived.ehp)}
                  </Typography>
                ),
                // Against the enemies on THIS stage, whether or not the place
                // adds anything to her sheet: a bonus
                // of zero still fights a different enemy, and that is what the
                // cell answers. `changed` blanks it where the two agree.
                ...(here && {
                  value2: changed(
                    derived.ehp == null ? NO_VALUE : fmtStatValue(HP_AXIS, derived.ehp),
                    hereEhp == null ? null : fmtStatValue(HP_AXIS, hereEhp),
                    t("area.hereTip"),
                  ),
                }),
                ...(preview &&
                  pair(
                    sheetEhp(preview.now, assumedIgnoreDef),
                    sheetEhp(preview.saved, assumedIgnoreDef),
                    (x) => fmtStatValue(HP_AXIS, x),
                  )),
              },
              // Her Ignore DEF is her sets' and her damage a reading of what
              // she wears: neither exists for a champion who wears none.
              ...(gear
                ? [
                    {
                      key: "igdef",
                      label: <Box component="span">{t("gearDetail.ignoreDef")}</Box>,
                      value: (
                        <Typography variant="label">{fmtIgnoreDef(derived.ignoreDef)}</Typography>
                      ),
                      // The area's Ignore DEF is a plain addend on hers, the way
                      // the solver folds it — so the second column is the sum, not
                      // a dash ("the ignore DEF from area
                      // bonuses is not applied").
                      ...(here &&
                        bonused && {
                          value2: changed(
                            fmtIgnoreDef(derived.ignoreDef),
                            fmtIgnoreDef(derived.ignoreDef + here.ignoreDef),
                          ),
                        }),
                      ...(savedSets &&
                        pair(
                          derived.ignoreDef,
                          ignoreDefWith(champ.ignoreDefOther, savedSets),
                          fmtIgnoreDef,
                        )),
                    },
                  ]
                : []),
              // How hard she HITS, beside how much she takes — her strongest
              // skill against the Settings enemy. Only where the host offers
              // the map (it owns the one sweep); a champion the sweep could
              // not read shows the dash with its reason.
              ...(gear && rosterDamage
                ? [
                    {
                      key: "damage",
                      label: (
                        <Explainer tip={t(ROSTER_DAMAGE_TIP)}>
                          <Box component="span" sx={{ color: DAMAGE_COLOR }}>
                            {t("gearDetail.damage")}
                          </Box>
                        </Explainer>
                      ),
                      value: <DamageValue row={rosterDamage.get(champ.id)} />,
                      // The host's own sweep against the place's enemy, with
                      // whatever the place adds folded in — blank until it
                      // lands. Not gated on a bonus, for the reason eHP is
                      // not: the enemy is the thing that differs.
                      ...(here && {
                        value2:
                          here.damage === undefined ? null : (
                            <DamageValue row={here.damage ?? undefined} here />
                          ),
                      }),
                      // No reading exists for gear she is not wearing — the
                      // Teams card's dash, for its reason.
                      // Saved first, so the dash leads and her reading follows.
                      ...(saved && {
                        value: (
                          <Explainer wrap tip={t("teams.noSavedDamage")}>
                            <Typography variant="label" sx={{ color: "text.secondary" }}>
                              {NO_VALUE}
                            </Typography>
                          </Explainer>
                        ),
                        value2: <DamageValue row={rosterDamage.get(champ.id)} />,
                      }),
                    },
                  ]
                : []),
            ]}
          />
        ) : // No stats: the column stays EMPTY. The card
        // still has its pieces and identity to show, and a "no stats yet"
        // line here only wrapped the name above it.
        null}
      </Stack>
      {/* Blessing + relic + bottom-row mastery, icon AND name: a hover plate
          cannot itself be hovered, so the names go
          here. A full-width row UNDER the map+stats, wrapping to their width
          — a mastery's description must never widen the card. The CARD
          placement puts the same three on the name line instead. */}
      {identity === "lines" && <ChampIdentityLines champ={champ} />}
    </Stack>
  );
}

/** The champion card's stand-in while a scroll is in flight (see
 *  `useRealized` in champTable.tsx): the card's own box and frame, with the
 *  header, the 3×3 map and the stat column sketched in — so a fast flick
 *  paints card-shaped blocks where the cards have not caught up, and nothing
 *  moves when they do. */
export function ChampCardSkeleton() {
  const card = CONTROLS.champCard;
  const mini = CONTROLS.gearMini;
  return (
    <Box
      sx={{
        width: card.cellW,
        height: card.cellH,
        boxSizing: "border-box",
        p: CONTROLS.gap.toolbar,
        overflow: "hidden",
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderColor: "divider",
      }}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
          <Skeleton
            variant="circular"
            width={CONTROLS.avatar.table}
            height={CONTROLS.avatar.table}
          />
          <Stack sx={{ flex: 1 }}>
            <Skeleton variant="text" width={CONTROLS.inspector.skeletonLine} />
            <Skeleton variant="text" width={CONTROLS.inspector.skeletonLine} />
          </Stack>
        </Stack>
        <Stack direction="row" spacing={CONTROLS.gap.section}>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(3, ${mini.cell}px)`,
              gap: mini.gap,
            }}
          >
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} variant="rounded" width={mini.cell} height={mini.cell} />
            ))}
          </Box>
          <Stack spacing={CONTROLS.gap.wrap} sx={{ flex: 1 }}>
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} variant="text" />
            ))}
          </Stack>
        </Stack>
      </Stack>
    </Box>
  );
}

/** THE champion card — `ChampSummary` in a card SHELL, for the champion
 *  surfaces that draw a champion as a card rather than a grid cell or a
 *  table row (`ChampView` = "card").
 *
 *  It is deliberately the same body the wearer-avatar hover has always shown:
 *  a champion reads identically whether she is hovered or laid out, and there
 *  is one place to change what a champion card says. The shell is all that is
 *  card-specific — a FIXED box (the grid's spacer maths depends on the pitch
 *  being exact, exactly as the portrait grid's does), the selection border,
 *  and the row handlers.
 *
 *  The TEAMS screen's `MemberCard` stays its own component: it draws a saved
 *  SNAPSHOT and its drift from worn gear (the → / ✕ slot marks, the now|saved
 *  stat columns, the holder chips, Equip/Update/Remove). None of that exists
 *  outside a saved team, which is why it is not a mode of this card.
 *
 *  MEMOIZED, and its props are kept memo-friendly (records, a shared index,
 *  primitives, and handlers the grid pins): it is laid out by the dozen in a
 *  grid whose host re-renders on every scroll event — see `ChampGrid`. */
export const ChampCard = memo(function ChampCard({
  champ,
  data,
  heroOf,
  rosterDamage,
  pieceById,
  here,
  gear = true,
  selected = false,
  cursor = false,
  onClick,
  onDoubleClick,
  menu,
}: {
  /** False = she can wear none here (a champion kind, not a copy): the card
   *  draws no gear column — see `ChampSummary`. */
  gear?: boolean;
  champ: UiChampion;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  rosterDamage?: RosterDamageMap | null;
  /** The vault by id — see `ChampSummary`. */
  pieceById?: Map<number, UiPiece>;
  /** A second stat column — see `ChampSummary`. */
  here?: React.ComponentProps<typeof ChampSummary>["here"];
  /** Ticked — the same border/tint the grid cell and the table row wear. */
  selected?: boolean;
  /** The keyboard cursor rests here (marked `data-cursor` for the ring). */
  cursor?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  /** Her menu: what a right-click, the Menu key and the outline reach. */
  menu?: { title: string; open: (at: MenuAt) => void };
}) {
  return (
    <Box
      data-cursor={cursor ? "true" : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      {...(menu ? rowMenuProps(menu.title, menu.open) : {})}
      sx={{
        width: CONTROLS.champCard.cellW,
        height: CONTROLS.champCard.cellH,
        boxSizing: "border-box",
        p: CONTROLS.gap.toolbar,
        // The body is sized for the box and CLIPPED, never allowed to push
        // it: a champion with a long faction line or four tags must leave
        // the pitch the spacers above and below her reserved.
        overflow: "hidden",
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderColor: selected ? "primary.main" : "divider",
        bgcolor: selected ? "action.selected" : "transparent",
        cursor: "default",
        userSelect: "none",
        "&:hover": { bgcolor: selected ? "action.selected" : "action.hover" },
      }}
    >
      <ChampSummary
        champ={champ}
        data={data}
        heroOf={heroOf}
        rosterDamage={rosterDamage}
        pieceById={pieceById}
        here={here}
        gear={gear}
        // A card CAN be hovered, so the three identity facts ride the name
        // line as icons and their names live on the hover — the height the
        // spelled-out lines took goes back to the champion.
        identity="icons"
      />
    </Box>
  );
});

// ---------------------------------------------------------------------------
// the piece card
// ---------------------------------------------------------------------------

/** Taking one champion's gear off-limits for the CURRENT search, from the
 *  wearer avatar's right-click menu — the Gear pool card's
 *  "Other champions' gear ▸ N champions excluded" list, reached where the
 *  wearer is actually in front of you.
 *
 *  Optional throughout, because the menu also opens on surfaces where there
 *  is no current search to exclude anyone from (the Gear page, the Teams
 *  page): there the item is simply absent rather than writing to whichever
 *  champion the Optimizer happens to have loaded. */
export type ProtectGear = {
  /** Already in `pool.excludedChampions`. */
  isProtected: (heroId: number) => boolean;
  /** Add / remove, saved to the current champion's settings. */
  setProtected: (heroId: number, on: boolean) => void;
  /** Off = the pool holds only this champion's own gear, so there is nothing
   *  another champion could be protected FROM. The item then renders
   *  disabled and says so, exactly as "Protect tags" does. */
  othersGear: boolean;
};

/** Filing the WEARER into a team, from the same right-click.
 *
 *  The champion acted on is the one under the cursor — a build proposing to
 *  take her gear is exactly when you notice she belongs in a team, and she is
 *  usually NOT the champion being optimized. So this takes a `heroId` rather
 *  than reading whoever the page has loaded.
 *
 *  Optional like [`ProtectGear`]: a surface with no teams document to write
 *  simply omits it and the item does not appear. */
export type AddToTeam = {
  /** The teams as they stand — what the submenu lists, and what a write
   *  merges into. */
  teams: Teams;
  /** Files her into `teamId`, or into a NEW team called `name` when null.
   *  Snapshotting her current gear is the write's own business
   *  (`addTeamMembers`), so both doors mean the same thing. A new team is
   *  born in `group` (null = none). */
  add: (heroId: number, teamId: string | null, name?: string, group?: string | null) => void;
};

/** The wearer under the gear icon — SFC source semantics, icons only:
 *  collection → champ avatar; vault → avatar + storage badge; inventory →
 *  nothing. Hover = champ summary, right-click = the champion's tag menu
 *  (the card's own right-click is the PIECE's — this one stops there). */
function Wearer({
  piece,
  data,
  heroOf,
  protectGear,
  addToTeam,
}: {
  piece: UiPiece;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  protectGear?: ProtectGear;
  addToTeam?: AddToTeam;
}) {
  const t = useT();
  const source = pieceSource(piece, data);
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const faces = useChampFaces();
  /** The team submenu's anchor — the "Add to team" row itself, so the list
   *  opens beside it rather than back at the cursor. */
  const [namingTeam, setNamingTeam] = useState(false);
  if (source.champion == null) return null;
  const champ = source.champion;

  return (
    <>
      {/* Her menu is this wearer menu (tags, team), so the face takes none. */}
      <ChampFace
        champ={champ}
        name={champDisplayName(champ, heroOf, t)}
        menu={false}
        source={{ k: "copy", heroId: champ.id }}
      >
        <Box
          sx={{ position: "relative", display: "inline-flex", cursor: "context-menu" }}
          // The card under it has its own right-click (the piece's tags):
          // this one stops there.
          {...rowMenuProps(champDisplayName(champ, heroOf, t), setMenuAt)}
          onClick={(e) => e.stopPropagation()}
        >
          <ChampAvatar champ={rosterRowOf(champ, heroOf)} size={G.avatar} copy />
          {source.kind === "vault" && (
            <Box
              data-testid="wearer-vault"
              sx={{
                position: "absolute",
                // The other corner is the copy's number.
                left: -G.badgeOut,
                bottom: -G.badgeOut,
                width: G.sourceBadge,
                height: G.sourceBadge,
                borderRadius: CONTROLS.microRadius,
                bgcolor: "background.paper",
                border: CONTROLS.hairline,
                borderColor: "divider",
                display: "grid",
                placeItems: "center",
                color: "text.secondary",
              }}
            >
              <Inventory2Outlined sx={{ fontSize: CONTROLS.microFont }} />
            </Box>
          )}
        </Box>
      </ChampFace>
      <RowMenu
        at={menuAt}
        onClose={() => setMenuAt(null)}
        heading={t("champMenu.heading")}
        name={champDisplayName(champ, heroOf, t)}
        // Her champion menu — the one every face opens — then what only a
        // piece's wearer offers.
        act={faces?.rows(champ.id, () => setMenuAt(null))}
        // Filing HER into a team. The champion under the cursor is the
        // subject — on a results card she is usually the one whose gear a
        // build wants to take, not the one being optimized, and that is
        // exactly the moment you notice she should be in a team.
        add={
          addToTeam != null
            ? [
                // The teams, grouped the way every other team list draws them
                // (`teamMenuRows`), plus the one door that makes a new one.
                <SubmenuRow
                  key="team"
                  icon={<MenuIcon of="addToTeam" />}
                  label={t("champTable.addToTeam")}
                >
                  {(closeSub) => (
                    <>
                      {teamMenuRows(addToTeam.teams).map((row) => {
                        if (row.kind === "head")
                          return (
                            <PickMenuHeading key={row.key}>
                              {teamGroupLabel(addToTeam.teams, row.groupId, t)}
                            </PickMenuHeading>
                          );
                        const team = addToTeam.teams.teams[row.id];
                        if (!team) return null;
                        const size = Object.keys(team.entries).length;
                        // Already a member: adding again RE-FREEZES her gear, so the row
                        // says so rather than looking like a no-op.
                        const alreadyIn = team.entries[String(champ.id)] != null;
                        return (
                          <MenuRow
                            key={row.id}
                            dense
                            onClick={() => {
                              addToTeam.add(champ.id, row.id);
                              closeSub();
                              setMenuAt(null);
                            }}
                            icon={<ColorDot color={team.color} />}
                            label={team.name}
                            trailing={
                              <MenuHint>
                                {alreadyIn
                                  ? t("champTable.teamAlreadyIn", { size, already: 1 })
                                  : size}
                              </MenuHint>
                            }
                          />
                        );
                      })}
                      {addToTeam.teams.order.length > 0 && <Divider />}
                      <MenuRow
                        dense
                        icon={<MenuIcon of="newTeam" />}
                        onClick={() => {
                          closeSub();
                          setMenuAt(null);
                          setNamingTeam(true);
                        }}
                        label={t("champTable.newTeam")}
                      />
                    </>
                  )}
                </SubmenuRow>,
              ]
            : undefined
        }
        // The pool verb, on the champion whose gear it is about. Same list
        // the Gear pool card's "N champions excluded" button edits — this is
        // the shortcut for the case you actually meet it in: a build proposes
        // taking a piece off someone you did not want touched. Still a
        // TOGGLE, drawn as a PLAIN ROW like the verbs around it; protected
        // state reads as a trailing note.
        change={
          protectGear != null
            ? [
                <Explainer
                  key="protect"
                  wrap
                  tip={t(
                    protectGear.othersGear
                      ? "gearDetail.protectTip"
                      : "gearDetail.protectNeedsOthersGear",
                    { othersGear: t("pool.othersGear") },
                  )}
                >
                  <MenuRow
                    dense
                    disabled={!protectGear.othersGear}
                    onClick={() => {
                      protectGear.setProtected(champ.id, !protectGear.isProtected(champ.id));
                      setMenuAt(null);
                    }}
                    icon={<MenuIcon of="protectGear" />}
                    label={t("gearDetail.protectGear")}
                    trailing={
                      protectGear.isProtected(champ.id) ? (
                        <MenuHint>{t("gearDetail.protectedNote")}</MenuHint>
                      ) : undefined
                    }
                  />
                </Explainer>,
              ]
            : undefined
        }
      />
      {namingTeam && addToTeam != null && (
        <TeamNameDialog
          label={t("champTable.teamName")}
          groups={addToTeam.teams.groups}
          // Named after the wearer, as the champion table names a new team
          // after its first champion; never the bare word "Team".
          initial={champDisplayName(champ, heroOf, t)}
          taken={Object.values(addToTeam.teams.teams).map((x) => x.name)}
          action={t("champTable.addToTeamAction")}
          onSubmit={(name, group) => addToTeam.add(champ.id, null, name, group)}
          // Closing it ends the whole gesture, submitted or cancelled: the
          // wearer menu underneath is what the user already left when they
          // reached the submenu, and letting it reappear on Cancel puts them
          // back where they were two steps ago.
          onClose={() => {
            setNamingTeam(false);
            setMenuAt(null);
          }}
        />
      )}
    </>
  );
}

/** A 3×3 field position the build leaves empty (locked or skipped slot). */
export function EmptySlotCard({ slot }: { slot: number }) {
  return (
    <Box
      sx={{
        border: CONTROLS.hairline,
        borderStyle: "dashed",
        borderColor: "divider",
        borderRadius: G.radius,
        minHeight: G.emptyMinH,
        display: "grid",
        placeItems: "center",
        color: "text.secondary",
        opacity: 0.4,
        p: G.pad,
      }}
    >
      <SlotIcon name={slotName(slot)} size={G.iconArt} />
    </Box>
  );
}

/**
 * One piece as an SFC-layout card: icon column left (set art in a rarity
 * frame, star row over the top edge — ascended stars purple from the left —
 * level chip, wearer below), stat column right in SFC's arrangement: the
 * main stat snug on one line, the ascension bonus as its own "+ STAT value"
 * line DIRECTLY under it (SFC gear-inspector placement), then the aligned
 * name · value · rolls · glyph substat grid. Stat values are PRE-glyph (SFC
 * semantics): the glyph bonus lives only in its own
 * signed green column, and a substat with a mythical bonus wears SFC's red
 * accent (MYTH_SX). Every stat line is nowrap — a card row must never break
 * into two lines.
 * No header line — slot reads from the card's 3×3 field position, the rest
 * from the icon (art, frame, stars, level chip; names in its tooltip).
 * Theorycraft: hosts may pass the piece AS SCORED with `real` alongside —
 * every changed line then wears the warning accent, real value on hover
 * (line arrays align 1:1; the transform never adds or removes lines).
 */
export function PieceCard({
  piece,
  real,
  ceiling,
  data,
  heroOf,
  protectGear,
  addToTeam,
  selected = false,
  sfcVerdict,
  sfcNamesRule = false,
  sfcDimmed = false,
  improveChance,
}: {
  piece: UiPiece;
  /** The untouched piece, when `piece` is a theorycrafted variant. */
  real?: UiPiece;
  /** Pre-run pool cards only: which halves of the shown upgrade state are a
   *  CEILING — a stat limit (or shield dilution) makes the lower steps
   *  compete, so the shown max reads "up to", not a commitment. Absent on
   *  build cards: there the solver's chosen state IS the scored one. */
  ceiling?: ShapeCeiling | null;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Present only where a CURRENT search's settings exist to write to (the
   *  Optimizer's Results tab): adds the wearer's "Protect this champion's
   *  gear" item to the avatar's right-click menu. Absent elsewhere, so the
   *  Gear and Teams pages never edit settings for a champion off screen. */
  protectGear?: ProtectGear;
  /** Present where a teams document exists to write to: adds "Add to team…"
   *  to the wearer's right-click menu. Absent elsewhere, so a surface with
   *  no teams to file into simply does not offer it. */
  addToTeam?: AddToTeam;
  /** Part of the host's selection (the gear grid's): the frame says so. */
  selected?: boolean;
  /** What the last uploaded sellfile says about this piece — a keep/sell
   *  wash over the card and the deciding rule's name under it. Absent (or
   *  for a piece the sellfile never judged) leaves the card untinted, which
   *  is what keeps "no verdict" distinct from "kept". */
  sfcVerdict?: SfcPieceVerdict;
  /** Name the deciding rule under the card. The wash paints regardless;
   *  the caption is for when the user asked about verdicts. */
  sfcNamesRule?: boolean;
  /** Compare mode: context beside the primaries, so it renders faded. */
  sfcDimmed?: boolean;
  /** The sellfile engine's improvement chance in percent, when shown. */
  improveChance?: number;
}) {
  const rarity = artifactRarityName(piece.rarity);
  // The piece's own tags, as marks down the card's left gutter — the rail
  // sits INSIDE the padding, left of the icon box, absolutely placed so a
  // tagged card and a bare one are the same card (nothing shifts).
  const tags = visibleTagsOf(data.tags, "gear", piece.id);
  const frameColor = (rarity && RARITY_COLORS[rarity]) || "divider";
  // Anomalous marker (SFC gear-inspector recipe): the frame keeps its rarity
  // COLOR and changes stroke STYLE — a dashed border plus an inner ring at
  // 55% alpha, separated by a 1px transparent spacer (two stacked inset
  // shadows; a single one would sit flush against the border and read as
  // one thick stroke). A plain STRING (not a theme callback): sx caches by
  // value, and the ring reuses frameColor's own rarity resolution.
  const anomalous = isAnomalousPiece(piece);
  const t = useT();
  const nowMs = useNowMs();
  const anomalousRing = `inset 0 0 0 1px transparent, inset 0 0 0 2px ${
    frameColor === "divider" ? PALETTE_VAR.divider : withAlpha(frameColor, 0.55)
  }`;
  const main = piece.lines.find((l) => l.kind === "primary") ?? null;
  const subs = piece.lines.map((l, at) => ({ l, at })).filter((x) => x.l.kind === "sub");
  // Substat rows in the GAME'S own order: anomalous lines sit at their
  // recorded position in the substat sequence (`UiAnomLine.at`), classic
  // lines fill the remaining positions in encounter order — without this a
  // piece like the sample amulet (three anomalous, then ACC) would render
  // the classic line first.
  const subRows: (
    { kind: "classic"; l: UiStatLine; at: number } | { kind: "anom"; a: UiAnomLine }
  )[] = [];
  {
    const anomAt = new Map(piece.anomalous.map((a) => [a.at, a]));
    const total = subs.length + piece.anomalous.length;
    let classic = 0;
    for (let pos = 0; subRows.length < total && pos < 16; pos++) {
      const a = anomAt.get(pos);
      if (a) subRows.push({ kind: "anom", a });
      else if (classic < subs.length) subRows.push({ kind: "classic", ...subs[classic++] });
    }
  }
  const ascendAt = piece.lines.findIndex((l) => l.kind === "ascend");
  const ascend = ascendAt >= 0 ? piece.lines[ascendAt] : null;
  // An upgrade theorycraft may ADD the ascension line (a piece that isn't
  // really ascended) — a missing real counterpart is crafted too.
  const realAscend = real && ascendAt >= 0 ? (real.lines[ascendAt] ?? null) : null;
  const ascendCrafted =
    ascend != null &&
    real != null &&
    (realAscend == null ||
      ascend.stat !== realAscend.stat ||
      ascend.flat !== realAscend.flat ||
      Math.abs(ascend.value - realAscend.value) > 1e-9);
  // Level theorycraft: the shown main value / level chip against the real
  // piece — same warning accent as every other crafted line.
  const realMain = real?.lines.find((l) => l.kind === "primary") ?? null;
  const mainCrafted =
    main != null && realMain != null && Math.abs(main.value - realMain.value) > 1e-9;
  const levelCrafted = real != null && piece.level !== real.level;
  // The main-stat line: what each half's hover says (the real value behind a
  // theorycraft), and the whole line as words. ONE plate for the line:
  // those notes while it fits; once it is cut, the line in
  // full over them.
  const mainNote =
    main && mainCrafted && realMain
      ? t(ceiling?.level ? "gearDetail.realMaxValue" : "gearDetail.realValue", {
          value: lineValue(preGlyph(realMain)),
        })
      : "";
  const ascendNote =
    ascend && ascendCrafted
      ? t(ceiling?.ascend ? "gearDetail.realMaxValue" : "gearDetail.realValue", {
          value: realAscend
            ? `${lineName(realAscend)} ${lineValue(preGlyph(realAscend))}`
            : NO_VALUE,
        })
      : "";
  const mainNotes = [mainNote, ascendNote].filter((n) => n !== "");
  const mainLine = [
    main ? `${lineName(main)} ${lineValue(preGlyph(main))}` : "",
    ascend ? `+ ${lineName(ascend)} ${lineValue(preGlyph(ascend))}` : "",
  ]
    .filter((s) => s !== "")
    .join(" ");
  const { measure: measureMain, cut: mainLineCut } = useCutText();
  // A piece drawn inside a plate (a pool row's "beaten by" card) keeps its
  // fixed skeleton: no unrolling there — never a plate inside a plate.
  const inPlate = useInPlate();
  const unrollMain = mainLineCut && !inPlate && mainLine !== "";
  const mainExplained = mainNotes.length > 1 ? <TipContent points={mainNotes} /> : mainNotes[0];
  // Theorycraft notes stay terse — the warning accent already says "crafted",
  // and the run's status line explains what that means once. A ceiling (lower
  // steps compete) is one word, "max", not a clause.
  // The theorycraft note behind the level: ONE whole key per case rather
  // than a suffix spliced on, so a translator can place "max" freely.
  const levelNote = !levelCrafted
    ? ""
    : t(ceiling?.level ? "gearDetail.levelRealMax" : "gearDetail.levelReal", {
        level: real.level,
      });
  const iconTip = pieceTip(t, piece, levelNote);
  return (
    <Stack
      spacing={G.rowGap}
      // FLEX GAP, not MUI's default sibling margins — and that is a fix, not a
      // preference (a card's icon dropped 6px the
      // moment it took its first tag). The tag rail below is absolutely
      // positioned so a tagged card and a bare one are the same card, but
      // margin-based spacing does not care: its selector gives every child
      // AFTER THE FIRST a top margin, and the out-of-flow rail is still a
      // first child, so the icon row became "the second one" and moved down
      // by exactly one row gap. `gap` applies between FLEX ITEMS, and an
      // absolutely positioned child is not one — so the rail costs nothing
      // wherever it sits in the markup.
      useFlexGap
      sx={{
        position: "relative",
        border: CONTROLS.hairline,
        borderColor: selected ? "primary.main" : "divider",
        // Selection outranks the sellfile wash: the user's own pick must stay
        // legible on a screen where every card may already be tinted.
        bgcolor: selected
          ? "action.selected"
          : sfcVerdict == null
            ? undefined
            : `rgba(var(--mui-palette-${sfcPalette(sfcVerdict)}-mainChannel) / ${G.sfcTintAlpha})`,
        borderRadius: G.radius,
        p: G.pad,
        // Compare mode: companions are CONTEXT, so they recede rather than
        // compete with the pieces the comparison is about.
        ...(sfcDimmed && { opacity: G.sfcCompanionOpacity }),
      }}
    >
      {tags.length > 0 && (
        <Box
          sx={{
            position: "absolute",
            left: G.tagRailX,
            // Level with the icon box's top edge: `top` takes px, not spacing
            // units, so the card padding is resolved through the theme.
            top: (t) => t.spacing(G.pad),
          }}
        >
          <TagMarks tags={tags} direction="column" />
        </Box>
      )}
      <Stack
        direction="row"
        spacing={G.colGap}
        sx={{ alignItems: "flex-start", position: "relative" }}
      >
        {/* icon column: rarity frame + star row + level chip, wearer below,
            then when the piece was last used — centred under the icon like
            the wearer. The column fits beside the
            substat rows, so the card keeps its size. */}
        <Stack spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center", width: G.iconBox }}>
          <Explainer tip={iconTip}>
            <Box
              sx={{
                position: "relative",
                width: G.iconBox,
                height: G.iconBox,
                borderRadius: G.radius,
                border: G.iconBorder,
                borderStyle: anomalous ? "dashed" : "solid",
                borderColor: frameColor,
                ...(anomalous ? { boxShadow: anomalousRing } : {}),
                display: "grid",
                placeItems: "center",
                color: "text.secondary",
              }}
            >
              <StarRow count={piece.rank} ascended={Math.min(piece.rank, piece.ascendLevel)} />
              <GearArt piece={piece} size={G.iconArt} />
              <Typography
                component="span"
                sx={{
                  position: "absolute",
                  right: -G.badgeOut,
                  bottom: -G.badgeOut,
                  fontSize: CONTROLS.microFont,
                  ...TABULAR,
                  bgcolor: "background.paper",
                  border: CONTROLS.hairline,
                  borderColor: "divider",
                  borderRadius: CONTROLS.microRadius,
                  px: G.levelPadX,
                  color: levelCrafted ? THEORYCRAFT_COLOR : "text.primary",
                }}
              >
                +{piece.level}
              </Typography>
              <ReworkBadge piece={piece} />
            </Box>
          </Explainer>
          <Wearer
            piece={piece}
            data={data}
            heroOf={heroOf}
            protectGear={protectGear}
            addToTeam={addToTeam}
          />
          <UsageMark
            entry={data.usage.pieces.get(piece.id)}
            nowMs={nowMs}
            data={data}
            heroOf={heroOf}
            withWearer
          />
        </Stack>
        {/* stat column: main stat with the ascension bonus appended on the
            SAME line (never a second header line),
            then the fixed-column substat grid so every card's rows align
            and the eye can walk across cards */}
        {/* overflow hidden (not minWidth 0): same flex-shrink effect, and
            the noWrap lines ellipsize instead of widening the card. */}
        <Stack spacing={CONTROLS.gap.wrap} sx={{ overflow: "hidden", flex: 1 }}>
          {/* Always drawn, even for a piece with neither line — the header
              row and its divider are part of the card's reserved skeleton,
              so their absence must not lift the substats. */}
          <Explainer
            bare
            tip={
              unrollMain ? (
                <IconLabelPlate label={mainLine} detail={mainExplained} />
              ) : (
                mainExplained
              )
            }
          >
            <Typography
              ref={measureMain}
              component="div"
              variant="body"
              noWrap
              sx={{ ...TABULAR, minHeight: G.mainRowH }}
            >
              {main && (
                <Box
                  component="span"
                  sx={{
                    color: mainCrafted ? THEORYCRAFT_COLOR : STAT_COLORS[main.stat],
                    fontWeight: 600,
                  }}
                >
                  {lineName(main)} {lineValue(preGlyph(main))}
                </Box>
              )}
              {ascend && (
                <Box
                  component="span"
                  sx={{
                    color: ascendCrafted ? THEORYCRAFT_COLOR : STAR_COLORS.ascension,
                    fontWeight: 600,
                    typography: "caption",
                  }}
                >
                  {main ? " " : ""}+ {lineName(ascend)} {lineValue(preGlyph(ascend))}
                </Box>
              )}
            </Typography>
          </Explainer>
          <Divider />
          <Box
            sx={{
              display: "grid",
              // ALWAYS `subRows` fixed tracks, however many substats the piece
              // actually has: a 2-substat piece reserves the same block as a
              // 4-substat one, so card height never wiggles with substat count
              // and a row of cards shares one baseline.
              gridTemplateRows: `repeat(${G.subRows}, ${G.subRowH}px)`,
              rowGap: CONTROLS.gap.wrap,
              alignContent: "start",
              // rows hug their fixed columns instead of stretching to the card
              // edge — an accented row must end with its glyph column, not run
              // out to the border.
              justifyItems: "start",
            }}
          >
            {subRows.map((row) => {
              if (row.kind === "anom") {
                // Anomalous substat row: shares the fixed columns; values are
                // two-decimal percents on the 1.25 grid; no glyph column
                // content — anomalous lines carry no glyphs.
                const a = row.a;
                return (
                  <Explainer key={`anom-${a.at}`} tip={anomAxisHover(a.axis, t)}>
                    <Box sx={SUB_LINE_SX}>
                      <Typography
                        variant="label"
                        noWrap
                        sx={{ color: ANOM_STAT_COLORS[a.axis], fontWeight: 600 }}
                      >
                        {t(ANOM_LABELS[a.axis])}
                      </Typography>
                      <Typography variant="label" noWrap sx={{ justifySelf: "end", ...TABULAR }}>
                        {fmtAnomValue(a.value)}
                      </Typography>
                      {/* Matched by AXIS, not position: the anomalous lines
                          keep their recorded slot in the substat sequence, and
                          a positional read would credit the wrong one. */}
                      <RollBadge
                        rolls={a.rolls}
                        was={real?.anomalous.find((r) => r.axis === a.axis)?.rolls}
                      />
                      <span />
                    </Box>
                  </Explainer>
                );
              }
              const { l, at } = row;
              // Theorycrafted glyph share: warning accent, real value on
              // hover ("+0" in warning = the run strips this glyph).
              const realLine = real?.lines[at];
              const glyphCrafted = realLine != null && Math.abs(l.glyph - realLine.glyph) > 1e-9;
              return (
                <Explainer
                  key={at}
                  tip={
                    l.myth !== 0
                      ? t("gearDetail.mythical", {
                          value: lineValue({ stat: l.stat, flat: l.flat, value: l.myth }),
                        })
                      : ""
                  }
                >
                  <Box sx={{ ...SUB_LINE_SX, ...(l.myth !== 0 && MYTH_SX) }}>
                    <Typography
                      variant="label"
                      noWrap
                      sx={{ color: STAT_COLORS[l.stat], fontWeight: 600 }}
                    >
                      {lineName(l)}
                    </Typography>
                    <Typography variant="label" noWrap sx={{ justifySelf: "end", ...TABULAR }}>
                      {lineValue(preGlyph(l))}
                    </Typography>
                    {/* `real` is the piece as it stands in the vault; `l` is
                        what is being SHOWN. During an upgrade run the two
                        differ, and the badge names which line took the roll. */}
                    <RollBadge rolls={l.rolls} was={realLine?.rolls} />
                    {l.glyph !== 0 || glyphCrafted ? (
                      (() => {
                        // The glyph's rarity tier on this piece — an "enhanced"
                        // glyph (above the common ceiling for the rank) wears a
                        // small dot before the value, so the card shows at a glance
                        // which glyphs are rarer. A theorycrafted glyph keeps its
                        // warning accent and skips the tier cue.
                        const enhanced = !glyphCrafted && glyphEnhanced(l, piece.rank);
                        const title = glyphCrafted
                          ? t("gearDetail.realValue", {
                              value:
                                realLine && realLine.glyph !== 0 ? glyphText(realLine) : NO_VALUE,
                            })
                          : enhanced
                            ? t("filter.gear.enhancedGlyphMid")
                            : "";
                        return (
                          <Explainer tip={title}>
                            <Stack
                              direction="row"
                              spacing={0.25}
                              sx={{ alignItems: "center", justifySelf: "end" }}
                            >
                              {enhanced && (
                                <Box
                                  sx={{
                                    width: G.glyphDot,
                                    height: G.glyphDot,
                                    borderRadius: CONTROLS.circle,
                                    bgcolor: "warning.main",
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              <Typography
                                variant="label"
                                noWrap
                                sx={{
                                  color: glyphCrafted ? THEORYCRAFT_COLOR : "success.main",
                                  fontWeight: 600,
                                }}
                              >
                                {glyphText(l)}
                              </Typography>
                            </Stack>
                          </Explainer>
                        );
                      })()
                    ) : (
                      <span />
                    )}
                  </Box>
                </Explainer>
              );
            })}
          </Box>
        </Stack>
      </Stack>
      {/* The rule that decided this piece — shown only while a keep/sell
          toggle is on, i.e. while the user is actually asking about
          verdicts. Unasked, the wash alone says which way it went and a
          caption on every card would be noise.
          It carries the rule's NAME only: prefixing "Sell · " would repeat
          in words what the colour already says. An unnamed rule falls back
          to the verdict word, since a caption slot with nothing in it
          answers nothing. Reserved height, so cards never change size. */}
      {/* One caption line for both: the rule's name shrinks into its ellipsis,
          the chance keeps its width, so the card never grows a second line. */}
      {(improveChance != null || (sfcVerdict != null && sfcNamesRule)) && (
        <Stack direction="row" sx={{ height: G.sfcRuleH, gap: CONTROLS.gap.wrap, minWidth: 0 }}>
          {sfcVerdict != null && sfcNamesRule && (
            // The name can outrun the card; the hover unrolls the ellipsis.
            <TruncatedText
              variant="hint"
              text={sfcVerdict.rule ?? t(sfcVerdictWord(sfcVerdict))}
              sx={{
                flex: 1,
                minWidth: 0,
                lineHeight: G.sfcRuleLine,
                color: `${sfcPalette(sfcVerdict)}.main`,
                // Unmatched gear is kept by DEFAULT, not by a decision — the
                // italic says "no rule covers this" without a second colour.
                ...(sfcVerdict.matched ? {} : { fontStyle: "italic" }),
              }}
            />
          )}
          {improveChance != null && (
            // A glyph and a figure, not a phrase: the rule's name keeps the
            // line, and the hover says what the figure is.
            <IconLabel
              label={t("filter.gear.improve")}
              detail={t("gearCard.improveChanceTip", { pct: Math.round(improveChance) })}
            >
              <Stack
                direction="row"
                sx={{ ml: "auto", alignItems: "center", flexShrink: 0, color: "text.secondary" }}
              >
                <ArrowUpwardRounded sx={CONTROLS.inlineGlyph} />
                <Typography variant="hint" sx={{ lineHeight: G.sfcRuleLine, ...TABULAR }}>
                  {t("gearCard.improveChance", { pct: Math.round(improveChance) })}
                </Typography>
              </Stack>
            </IconLabel>
          )}
        </Stack>
      )}
    </Stack>
  );
}
