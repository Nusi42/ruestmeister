// The shared roster vocabulary every champion surface speaks: the in-game
// roster comparator (SSOT heroType.rarityOrder / affinityRosterOrder), the
// localized faction names, and the
// SFC-style hero avatar (rarity-bordered, with the star row). The champion
// FILTER is the catalog in `src/filters/champDims.tsx`.
//
// There is ONE champion picker and it is `ChampTable` (src/optimizer/
// champTable.tsx) — the optimizer, the Champions screen and the plan/team
// dialogs all host that same table. A second, thinner live-bridge list used
// to live here; it was folded in, so the picker now
// reads the synced account store everywhere.

import { type ReactNode, type ComponentProps } from "react";
import { onGameNames } from "./gameNames";
import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";
import ButtonBase from "@mui/material/ButtonBase";
import PersonOffRounded from "@mui/icons-material/PersonOffRounded";
import StarBorderRounded from "@mui/icons-material/StarBorderRounded";
import StarRounded from "@mui/icons-material/StarRounded";
import gameSurface from "./gameSurface";
import { api, type RosterChamp } from "./api";
import {
  FACE_MORE_CHIP,
  IconLabel,
  NAME_LOOK,
  ROUNDED,
  useElementWidth,
  plainName,
} from "./components";
import { ChampFace } from "./champFaceParts";
import type { FaceSource } from "./faceCard";
import { useT, type TranslateFn } from "./i18n";
import { rarityName } from "./relics";
import { OwnCopyBadge } from "./copyBadge";
import { compareCopies, nameWithCopy } from "./copyMarks";
import { ChampBadgeRow, type IdentitySubject } from "./champIdentity";
import { type ChampLocation } from "./optimizer/model";
import { AFFINITY_ROSTER_ORDER, RARITY_ORDER } from "./heroKind";
import { useHeroRow } from "./optimizer/useAccount";
import { shortName } from "./stats";
import { GameIcon } from "./icons";
import { CONTROLS, RARITY_COLORS, STAR_COLORS } from "./theme";

const HERO_TYPE = gameSurface.staticData.heroType;

const rarityRank = (r: string | null) => (r ? RARITY_ORDER.indexOf(r) : -1);
const affinityRank = (a: string | null) => (a ? AFFINITY_ROSTER_ORDER.indexOf(a) : -1);
/** The game's champion index: faction (the alliances' menu order), then
 *  rarity, then affinity, then oldest first. Unknown values sort last. */
const FACTION_INDEX_ORDER: string[] = Object.values(
  HERO_TYPE.factionAlliances as Record<string, string[]>,
).flat();
const AFFINITY_INDEX_ORDER: string[] = HERO_TYPE.affinityIndexOrder;
const lastIfMissing = (order: string[], v: string | null) => {
  const i = v ? order.indexOf(v) : -1;
  return i < 0 ? order.length : i;
};

/**
 * The in-game roster order: the game's champion list sorted By Rank, its
 * default (SSOT `heroType._orderComment`). Stars ↓, level ↓, ascension ↓,
 * rarity ↓, empowerment ↓, awakening ↓, affinity (Void highest), base id ↓,
 * then the copy's number, else newest copy first.
 */
export function rosterOrder(a: RosterChamp, b: RosterChamp): number {
  return (
    b.grade - a.grade ||
    b.level - a.level ||
    b.ascension - a.ascension ||
    rarityRank(b.rarity) - rarityRank(a.rarity) ||
    b.empower - a.empower ||
    b.blessingGrade - a.blessingGrade ||
    affinityRank(b.affinity) - affinityRank(a.affinity) ||
    b.baseId - a.baseId ||
    compareCopies(a, b) ||
    b.id - a.id
  );
}

/** By rank: stars ↓, then rarity ↓, then the in-game order. */
export function rankOrder(a: RosterChamp, b: RosterChamp): number {
  return b.grade - a.grade || rarityRank(b.rarity) - rarityRank(a.rarity) || rosterOrder(a, b);
}

/** By rarity: rarity ↓, then the in-game order (stars ↓ first). */
export function rarityOrder(a: RosterChamp, b: RosterChamp): number {
  return rarityRank(b.rarity) - rarityRank(a.rarity) || rosterOrder(a, b);
}

/** The in-game order of the game's champion INDEX (SSOT
 *  `heroType.affinityIndexOrder`): faction, rarity (Mythical first),
 *  affinity, then her id, oldest first — the Index page's in-game order,
 *  where every row is one kind. */
export function indexOrder(a: RosterChamp, b: RosterChamp): number {
  return (
    lastIfMissing(FACTION_INDEX_ORDER, a.faction) - lastIfMissing(FACTION_INDEX_ORDER, b.faction) ||
    // Highest first: rarityOrder is ascending, so b before a.
    rarityRank(b.rarity) - rarityRank(a.rarity) ||
    lastIfMissing(AFFINITY_INDEX_ORDER, a.affinity) -
      lastIfMissing(AFFINITY_INDEX_ORDER, b.affinity) ||
    a.baseId - b.baseId
  );
}

/** The in-game order of the Altar of Souls' Soul Collection:
 *  rarity, Mythical first, then the newest champion first —
 *  the Index's in-game order while its Souls view is on. */
export function soulCollectionOrder(a: RosterChamp, b: RosterChamp): number {
  return rarityRank(b.rarity) - rarityRank(a.rarity) || b.baseId - a.baseId;
}

// The game's LOCALIZED faction display names (enum name → text in the game
// account's language), resolved through the game's own Localizer at corpus
// dump time (SSOT artifacts.factionNameKeys) and served by the app — display
// text is NEVER hardcoded or derived from enum identifiers (which even
// differ from the names: `Samurai` displays as Shadowkin, `Olympians` as
// Argonites). Only the 16 live factions resolve; an unmapped name (corpus
// older than a new faction) falls back to a camelCase split until the next
// corpus dump.
let FACTION_LABELS: Record<string, string> = {};

/** Fetches the localized faction names once — the app bootstrap calls this
 *  before any roster surface renders. */
export async function loadFactionLabels(): Promise<void> {
  try {
    FACTION_LABELS = await api.factionLabels();
  } catch {
    /* corpus without the map — the split fallback keeps labels readable */
  }
}

// The names follow the game's language: labels already read are read again.
onGameNames(() => {
  if (Object.keys(FACTION_LABELS).length > 0) void loadFactionLabels();
});

export function factionLabel(name: string): string {
  return FACTION_LABELS[name] ?? name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

/** True when the game's own name list knows this faction. Boss and NPC
 *  HeroTypes carry the placeholder faction instead of a real one — printing
 *  that beside a dungeon boss says nothing, so surfaces that meet them (the
 *  stage picker) ask first. */
export function hasFactionLabel(name: string | null | undefined): boolean {
  return name != null && FACTION_LABELS[name] != null;
}

/** The game's own ShortName for a roster row, for places where a full name
 *  would not fit (the portrait grid). Placeholder-aware and falls back to the
 *  full name, exactly like the battle cards — same helper, one behaviour. */
export function rosterShortName(c: RosterChamp): string {
  return nameWithCopy(shortName({ short_name: c.shortName, name: c.name, type_id: c.typeId }), c);
}

// ---- roster vocabulary the filter catalog reads --------------------------
// The filter itself lives in `src/filters/champDims.tsx` (one descriptor per
// dimension); this file keeps the vocabulary every champion surface shares.

/** Every location — what the filter shows when nothing is narrowed. */
export const ALL_LOCATIONS: ChampLocation[] = ["collection", "vault", "reserve"];

/** The outer box of a `ChampAvatar` of portrait `size`: the portrait plus
 *  its rarity ring. A line that must hold one reserves this. */
export function avatarFrame(size: number): number {
  return size + 5;
}

/**
 * SFC-style champion avatar: rarity-colored border, rounded square. With
 * `stars`, the rank/ascension/awakening star row overlaps the top edge (the
 * SFC gear-inspector treatment) — gold = rank, purple = ascended, red =
 * awakened — so tables don't need a ★ column.
 */
export function ChampAvatar({
  champ,
  size = CONTROLS.avatar.default,
  stars = false,
  affinity = false,
  identity,
  badgeSize,
  badgesInside,
  copy,
}: {
  champ: RosterChamp;
  size?: number;
  stars?: boolean;
  /** Affinity emblem in the portrait's bottom row — the roster surfaces show
   *  it so a champion's element reads off the portrait alone (rarity is
   *  already the frame colour, stars the row above). */
  affinity?: boolean;
  /** The champion whose BLESSING and RELIC join that row. Separate from
   *  `champ` because the table has a fuller record (the synced account row)
   *  than the one it renders the portrait from. */
  identity?: IdentitySubject;
  /** Mark size in that row; defaults to the affinity emblem's. */
  badgeSize?: number;
  /** The bottom row sits on the art rather than hanging below it
   *  (`ChampBadgeRow`'s `inside`). */
  badgesInside?: boolean;
  /** NO NAME stands beside this portrait: it says which copy she is.
   *  "bare" = only while its table hides the names. */
  copy?: boolean | "bare";
}) {
  const border = (champ.rarity && RARITY_COLORS[champ.rarity]) || "transparent";
  const grade = Math.max(0, Math.min(6, champ.grade));
  const ascended = Math.max(0, Math.min(grade, champ.ascension));
  // Awakening (`blessingGrade`) nests inside ascension — the game's own rule,
  // and true of all 1,599 champions on the reference account. Clamped anyway:
  // a star row is not the place to discover a bad read.
  const awakened = Math.max(0, Math.min(ascended, champ.blessingGrade));
  const frame = (
    <Box
      // The face-card sweep finds every portrait by this (docs/face-cards.md).
      data-portrait=""
      sx={{
        width: avatarFrame(size),
        height: avatarFrame(size),
        flexShrink: 0,
        ...ROUNDED,
        borderWidth: CONTROLS.avatar.ring,
        borderStyle: "solid",
        borderColor: border,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* face-card: the portrait primitive (ChampAvatar); each caller owns the hover */}
      <GameIcon
        kind="hero"
        id={champ.typeId}
        size={size}
        fallback={(champ.name ?? String(champ.typeId)).slice(0, 2)}
        alt={champ.name ?? String(champ.typeId)}
        framed
      />
    </Box>
  );
  // The portrait's bottom row — affinity, blessing, relic, on the game's own
  // dark chips. `identity` is what a surface OPTS INTO; `affinity` alone shows
  // just the element, which is what the surfaces that never carry a relic want
  // (the champ table's list view draws blessing and relic in columns of their
  // own, so the row there would only repeat them). `RosterChamp` structurally
  // satisfies `IdentitySubject`, so the blessing/relic half is gated on the
  // PROP being passed, never on the subject having the fields — that is
  // exactly how a blessing chip would otherwise leak onto every roster row.
  const badges = ((affinity && champ.affinity) || identity) && (
    <ChampBadgeRow
      champ={identity ?? champ}
      identity={identity != null}
      affinity={affinity ? champ.affinity : null}
      size={badgeSize ?? CONTROLS.affinityEmblem}
      inside={badgesInside}
    />
  );
  if (!stars && !badges && !copy) return frame;
  return (
    <Box data-portrait-box="" sx={{ position: "relative", flexShrink: 0 }}>
      {frame}
      {stars && <StarRow count={grade} ascended={ascended} awakened={awakened} />}
      {badges}
      {copy && (
        <OwnCopyBadge id={champ.id} typeId={champ.typeId} face={size} bare={copy === "bare"} />
      )}
    </Box>
  );
}

/** One face in lists that may name a champion more than once (the roles):
 *  pointing at it rings every face of that champion, `lit` being the one
 *  pointed at. An outline, so nothing moves. */
export function LitFace(props: {
  id: number;
  lit: number | null;
  onLit: (id: number | null) => void;
  children: ReactNode;
}) {
  return (
    <Box
      data-lit={props.lit === props.id || undefined}
      onMouseEnter={() => props.onLit(props.id)}
      onMouseLeave={() => props.onLit(null)}
      sx={{
        borderRadius: CONTROLS.microRadius,
        outlineStyle: props.lit === props.id ? "solid" : "none",
        outlineWidth: CONTROLS.focusRing,
        outlineColor: "primary.main",
        outlineOffset: CONTROLS.focusRing,
      }}
    >
      {props.children}
    </Box>
  );
}

/**
 * The portraits at the head of a pick row — who was in this fight,
 * this run, this team.
 *
 * ONE strip, because there were three: the run history built it inline, the
 * past-battle list built the same thing again from a different id space, and a
 * single-champion row passed a bare avatar that measured differently from
 * both. The rules they now share:
 *
 *  - **It never outgrows its cell.** At most `historyFaceCount` faces are
 *    DRAWN and the remainder becomes a "+N" mark. Six portraits already say
 *    "a full team"; a seventh says nothing a count does not, and a strip that
 *    grew with its list is what slid under the outcome badge and the name.
 *  - **A missing champion still takes its place.** A face the roster cannot
 *    resolve is a ghost slot, not a closed-up strip: the row's columns must
 *    not shift because one member was sold — and the ghost says so on hover,
 *    where an invisible gap read as a layout bug.
 *  - **It answers "who is that?" by itself.** Every face carries her name on
 *    hover (with the empower level that tells two copies apart), and the
 *    "+N" shows the whole team (`TeamPlate`). The strip IS a row's identity now:
 * a fight row is titled by its place and a team
 *    row by its name, and neither repeats the members as text.
 *
 * `size` defaults to `avatar.pickRow` — smaller than a standalone portrait's,
 * because six of these share one row with the name being read.
 */
export function FaceStrip({
  champs,
  total,
  count = CONTROLS.historyFaceCount,
  size = CONTROLS.avatar.pickRow,
  reserve = 0,
  sourceOf,
  infoOf,
  markOf,
  onFaceClick,
  menu = true,
  spacingPx,
  seats = false,
  affinity = false,
  stars = false,
  named = false,
}: {
  /** Her name stands beside the strip: the face wears no copy number. */
  named?: boolean;
  /** The faces to draw, in board order. A roster row draws her portrait
   *  with its rarity frame; an `ArtFace` (a type id and a name — an archived
   *  fight's ally, who may not be on the roster at all) draws the shipped
   *  art alone. A null is a champion the roster no longer has; it keeps its
   *  slot, as a ghost. */
  champs: (RosterChamp | ArtFace | null)[];
  /** How many there REALLY are, when the caller already sliced. Defaults to
   *  what it passed, so the common case needs no second number. */
  total?: number;
  /** How many faces to DRAW before the rest become a "+N". Defaults to the
   *  team strip's six; the opponent strip on a fight row draws five, which is
   *  a whole arena side. */
  count?: number;
  size?: number;
  /** Room for this many faces whatever the team holds: a short team keeps
   *  the full team's width, so what stands beside it (a name over the
   *  faces) does not shrink with it. */
  reserve?: number;
  /** WHAT EACH FACE IS (`FaceSource`, required): the strip draws, the
   *  source decides the card. `index` is the face's place in `champs`. */
  sourceOf: (champ: RosterChamp | ArtFace, index: number) => FaceSource;
  /** Words about one face where it stands, on a plate above its card. */
  infoOf?: (champ: RosterChamp | ArtFace, index: number) => ReactNode;
  /** A small MARK under one face — a dot saying this champion differs from
   *  some baseline the host knows about (the newest build, in the seed menu's
   *  build list). Absent for every face the host says nothing about, which is
   *  every face in every other strip. */
  markOf?: (champ: RosterChamp | ArtFace, index: number) => ReactNode | null;
  /** Clicking a face means "work on this one". Given, the faces become
   *  buttons; absent, the strip is a picture and nothing in it is pressable.
   *
   *  The ghost and the "+N" stay unpressable either way: a champion who is
   *  gone cannot be worked on, and the count is not one champion. */
  onFaceClick?: (champ: RosterChamp | ArtFace, index: number) => void;
  /** Her champion menu on right-click, for a face the account owns. On by
   *  default; off only where the strip is itself a
   *  menu row whose right-click must stay the row's. */
  menu?: boolean;
  /** The room between faces in px, negative to overlap — set by
   *  `FitFaceStrip`, which measures; absent, the wrap gap. */
  spacingPx?: number;
  /** A null is a SEAT nobody is in yet, not a champion who is gone: the
   *  dashed frame alone, no glyph and no hover — a team still to be set
   *  ("a skeleton 5 vs 5"). */
  seats?: boolean;
  /** Each face wears its affinity emblem bottom left: where brews matter
   *  (the Farm page). */
  affinity?: boolean;
  /** Each roster face wears its rank's stars on its top edge. */
  stars?: boolean;
}) {
  const t = useT();
  const shown = champs.slice(0, count);
  const apart = spacingPx == null ? CONTROLS.gap.wrap : `${spacingPx}px`;
  const all = total ?? champs.length;
  const extra = all - shown.length;
  return (
    // The count OVERLAYS the last portrait rather than following the strip:
    // a team of 300 made it "+293", which is four
    // glyphs of extra width that pushed the name and its detail line right
    // and left the strip wider than the cell reserves for it. Absolutely
    // placed over the corner, it costs the row nothing however big the
    // number is, and it still reads as belonging to the faces.
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        // The strip is as wide as its faces and never gives that up: shrunk
        // in a row beside a name, its faces were drawn on over the name
        // (the Routine page's enemy list).
        flexShrink: 0,
        position: "relative",
        // THE DROP THE MARKS HANG IN, reserved as bottom padding and only
        // where a host can hang one: a dot sits at `top: 100%` of its face, so
        // without this it overflowed the strip and landed on whatever the row
        // below it happened to be. A strip with no `markOf` pays nothing, and
        // its faces still measure exactly one face tall.
        ...(markOf && { pb: `${CONTROLS.hairline + CONTROLS.faceMark}px` }),
        // The stars stand out over the top edge: their room, so a list's rows
        // never touch.
        ...(stars && { pt: `${-CONTROLS.avatar.starLift}px` }),
      }}
    >
      {shown.map((c, i) => {
        // APART: an overlap hid the left edge of every
        // portrait but the first. Only `FitFaceStrip` overlaps, and only in a
        // cell too narrow for six whole faces.
        const overlap = {
          ml: i === 0 ? 0 : apart,
          flex: "0 0 auto",
        };
        if (!c) {
          const frame = <GhostFace key={i} size={size} seat={seats} sx={overlap} />;
          return seats ? (
            frame
          ) : (
            // The slot a sold champion leaves — a GHOST, never an invisible
            // gap: a hole in a strip read as a layout bug, and the hover is
            // where "who was that?" gets its answer.
            <IconLabel key={i} label={t("champion.gone")}>
              {frame}
            </IconLabel>
          );
        }
        // Her name on the hover, with the empower level that tells two copies
        // apart — the strip is the row's identity now, so it has to answer
        // "who is that?" on its own.
        const roster = isRosterChamp(c);
        const label = faceName(t, c);
        const mark = markOf?.(c, i) ?? null;
        const face = (
          // The mark hangs CLEAR OF the portrait, centred under it, and is
          // absolutely placed inside a cell whose own height is the face's —
          // so it never sits on the art it is about and never makes the row
          // taller (both halves). The strip reserves
          // the drop as bottom padding, which costs a row with no marks
          // nothing: the faces still measure one face tall.
          <Box
            sx={{
              ...overlap,
              position: "relative",
              display: "inline-flex",
            }}
          >
            {/* face-card: FaceStrip's face; the ChampFace below wraps it */}
            {roster ? (
              <ChampAvatar
                champ={c}
                size={size}
                stars={stars}
                affinity={affinity}
                badgeSize={CONTROLS.champBadgeRow.markStrip}
                copy={!named}
              />
            ) : (
              <ArtAvatar face={c} size={size} copy={!named} />
            )}
            {mark && (
              <Box
                sx={{
                  position: "absolute",
                  left: "50%",
                  // Fully BELOW the frame: `top: 100%` starts where the
                  // portrait ends, and the gap keeps it off the border.
                  top: "100%",
                  mt: `${CONTROLS.hairline}px`,
                  transform: "translateX(-50%)",
                  display: "inline-flex",
                  pointerEvents: "none",
                }}
              >
                {mark}
              </Box>
            )}
          </Box>
        );
        // PRESSABLE where the host takes a pick. `ButtonBase` rather than a
        // Button: this is a portrait that acts, and it must bring none of a
        // button's own box with it — the strip's geometry is the faces'.
        // The hover stays OUTSIDE it, so the name plate belongs to the whole
        // face whether or not it is a control.
        const pressable = onFaceClick ? (
          <ButtonBase
            // A NAME, because a portrait is not one: the hover beside it is a
            // hover, and a button whose whole content is an image announces
            // nothing without this. It is the same words the name plate says.
            aria-label={plainName(label)}
            onClick={(e) => {
              // The strip sits INSIDE other controls (the subject button),
              // so a face must not also press the thing it is drawn on.
              e.stopPropagation();
              onFaceClick(c, i);
            }}
            focusRipple
            sx={{ ...ROUNDED, display: "inline-flex" }}
          >
            {face}
          </ButtonBase>
        ) : (
          face
        );
        // Her card, menu and name plate: `ChampFace`, the one hover every
        // champion face has. Its card leads with saved gear, then the host's
        // own (`hoverOf`), then her copy's or her type's.
        return (
          <ChampFace
            key={i}
            champ={c}
            name={label}
            source={sourceOf(c, i)}
            info={infoOf?.(c, i)}
            menu={menu}
          >
            {pressable}
          </ChampFace>
        );
      })}
      {Array.from({ length: Math.max(0, reserve - shown.length) }, (_, i) => (
        // An empty slot, the ghost's geometry, unseen.
        <Box
          key={`r${i}`}
          aria-hidden
          sx={{
            ml: shown.length + i === 0 ? 0 : apart,
            flex: "0 0 auto",
            width: avatarFrame(size),
            height: avatarFrame(size),
            visibility: "hidden",
          }}
        />
      ))}
      {extra > 0 && (
        // A CORNER CHIP on the last portrait, not a badge beside the strip.
        // It is deliberately its own small thing rather than a `CountBadge`:
        // that one is 18px tall with room for a word, so "+293" spanned two
        // faces and sat across the middle of them.
        // This is one line of digits in the top-right corner: the one below
        // it is the copy's number. Its hover is the WHOLE
        // team (`TeamPlate`), not just the ones it stands for.
        <IconLabel
          label={t("faceStrip.teamCount", { count: all })}
          detail={<TeamPlate champs={champs} total={all} seats={seats} />}
          wide={all > CONTROLS.teamPlate.namedCol && all <= CONTROLS.teamPlate.named}
        >
          <Box component="span" sx={FACE_MORE_CHIP}>
            +{extra}
          </Box>
        </IconLabel>
      )}
    </Box>
  );
}

/** A strip that FILLS its cell: faces apart while
 *  they fit, overlapped when they do not — down to `faceFitMinShow` of each
 *  face — and past that the rest become the "+N". It measures, because only
 *  the laid-out cell knows its width. */
export function FitFaceStrip({
  end = false,
  whole = false,
  max = CONTROLS.historyFaceCount,
  ...props
}: Omit<ComponentProps<typeof FaceStrip>, "count" | "reserve" | "spacingPx"> & {
  /** Flush against the cell's END, as a pick row's faces sit against the
   *  name (`FACE_SLOT`): a short team beside its name, not across a hole. */
  end?: boolean;
  /** As many WHOLE faces as the cell holds, apart, with no cap at a team's
   *  six — a run's Now line, where every face is someone being written. */
  whole?: boolean;
  /** How many faces it draws at most before the "+N" — a team's six by
   *  default; the Shard Tracker squeezes a whole x10 into a card. */
  max?: number;
}) {
  const [ref, width] = useElementWidth();
  const face = CONTROLS.faceStripW(1, props.size);
  const gap = CONTROLS.faceGapPx;
  const n = whole ? props.champs.length : Math.min(props.champs.length, max);
  let count = n;
  let spacing = gap;
  if (whole) {
    if (width > 0) count = Math.max(1, Math.min(n, Math.floor((width + gap) / (face + gap))));
  } else if (width > 0 && n > 1 && n * face + (n - 1) * gap > width) {
    const minStep = CONTROLS.faceFitStep(props.size);
    count = Math.max(1, Math.min(n, Math.floor((width - face) / minStep) + 1));
    if (count > 1) spacing = Math.min(gap, (width - face) / (count - 1) - face);
  }
  return (
    <Box
      ref={ref}
      sx={{
        width: "100%",
        minWidth: 0,
        // A flex box, so the strip is as wide as its faces and its "+N"
        // sits on the last one, not at the cell's far edge.
        display: "flex",
        ...(end && { justifyContent: "flex-end" }),
      }}
    >
      <FaceStrip {...props} count={count} spacingPx={spacing} />
    </Box>
  );
}

/** A face the strip can draw from art alone: an archived fight's ally, who
 *  is known by hero TYPE id and the name the capture recorded — she may be
 *  on the roster, or sold since, or never owned (a friend's champion). */
export type ArtFace = {
  typeId: number;
  name: string | null;
  /** The account's copy, where the face is one of ours: her card is then
   *  hers, not a stranger's. */
  id?: number;
  /** Her rarity where the caller knows better than the game's list, which the
   *  portrait reads itself (`ArtAvatar`). */
  rarity?: string | null;
};

/** Champions a list knows by type id, as faces. `heroIdOf`: the account's copy
 *  in place `i`, where that is known (a battle's build names who fought) — she
 *  then wears her number. Never for an enemy, and never a guess. */
export const artFaces = (
  typeIds: readonly number[],
  nameOf: (typeId: number) => string | null | undefined,
  heroIdOf?: (i: number) => number | undefined,
): ArtFace[] =>
  typeIds.map((typeId, i) => ({
    typeId,
    name: nameOf(typeId) ?? null,
    id: heroIdOf?.(i) || undefined,
  }));

/** A face's name in words, with the empower level that tells two copies
 *  apart. A capture that kept no name says so in words, never the type id
 *  (that stays the portrait's `alt`, where evidence belongs). */
function faceName(t: TranslateFn, c: RosterChamp | ArtFace): string {
  if (!isRosterChamp(c)) return c.name == null ? t("champion.gone") : nameWithCopy(c.name, c);
  const name = c.name == null ? null : nameWithCopy(c.name, c);
  return c.empower > 0
    ? // name-mark-allow: drawn in the name look by its caller (ChampName, the plate's own name)
      t("faceStrip.nameEmpowered", { name: name ?? "", empower: c.empower })
    : (name ?? t("champion.gone"));
}

/** The slot of a champion the roster no longer has (a ghost, the hover says
 *  why), or with `seat` a seat nobody is in yet (the dashed frame alone). */
function GhostFace({ size, seat, sx }: { size: number; seat: boolean; sx?: SxProps<Theme> }) {
  return (
    <Box
      sx={[
        {
          width: avatarFrame(size),
          height: avatarFrame(size),
          ...ROUNDED,
          borderWidth: CONTROLS.avatar.ring,
          borderStyle: "dashed",
          borderColor: "text.disabled",
          color: "text.disabled",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flex: "0 0 auto",
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {!seat && <PersonOffRounded sx={{ fontSize: size * 0.6 }} />}
    </Box>
  );
}

/**
 * The "+N" chip's hover: the WHOLE team, in team order, scaled by its size
 * (`CONTROLS.teamPlate`). Up to `named` members, every face with its name.
 * Past that, the first `grid` faces, "and N more", and the team by rarity —
 * the frame colour each face already wears, counted. It draws only what the
 * strip already holds (shipped portraits, no fetch), and only while open.
 */
function TeamPlate({
  champs,
  total,
  seats,
}: {
  champs: (RosterChamp | ArtFace | null)[];
  total: number;
  seats: boolean;
}) {
  const t = useT();
  const P = CONTROLS.teamPlate;
  const named = total <= P.named;
  const drawn = champs.slice(0, named ? P.named : P.grid);
  const more = total - drawn.length;
  const face = (c: RosterChamp | ArtFace | null, i: number) =>
    c ? (
      // A face inside a hover plate opens nothing of its own.
      <ChampFace
        key={i}
        champ={c}
        name={faceName(t, c)}
        source={{ k: "noCard", why: "inPlate" }}
        menu={false}
      >
        {isRosterChamp(c) ? (
          <ChampAvatar champ={c} size={P.face} />
        ) : (
          <ArtAvatar face={c} size={P.face} />
        )}
      </ChampFace>
    ) : (
      <GhostFace key={i} size={P.face} seat={seats} />
    );
  if (named)
    return (
      <Box
        data-team-plate="named"
        sx={{
          display: "grid",
          gridTemplateColumns: total > P.namedCol ? "1fr 1fr" : "1fr",
          columnGap: P.colGap,
          rowGap: P.gap,
          mt: P.gap,
        }}
      >
        {drawn.map((c, i) => (
          <Box
            key={i}
            sx={{ display: "flex", alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}
          >
            {face(c, i)}
            <Box component="span" sx={{ color: "text.primary", minWidth: 0 }}>
              {c ? faceName(t, c) : seats ? "" : t("champion.gone")}
            </Box>
          </Box>
        ))}
      </Box>
    );
  // The team by rarity, highest first; a face whose rarity nobody knows is
  // in the count above and in no line here.
  const byRarity = new Map<string, number>();
  for (const c of champs) if (c?.rarity) byRarity.set(c.rarity, (byRarity.get(c.rarity) ?? 0) + 1);
  const rarities = [...RARITY_ORDER]
    .reverse()
    .filter((r) => byRarity.has(r))
    .map((r) => t("faceStrip.rarityCount", { count: byRarity.get(r)!, rarity: rarityName(t, r) }))
    .join(" · ");
  return (
    <Box data-team-plate="grid" sx={{ mt: P.gap }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(${P.cols}, max-content)`,
          gap: CONTROLS.gap.wrap,
        }}
      >
        {drawn.map(face)}
      </Box>
      {more > 0 && <Box sx={{ mt: P.gap }}>{t("faceStrip.andMore", { count: more })}</Box>}
      {rarities && <Box>{rarities}</Box>}
    </Box>
  );
}

/**
 * A champion NAMED in a hover's sentence: her face, then her name in the name
 * look (`markName`'s) — "Gear kept by [face] Alaz after them in the team".
 * The slot a catalog sentence fills with markup (`tNodes`), so the sentence
 * stays one key a translator can reorder (`docs/ui-rules.md`, "A name in a
 * hover is shown, not just said"). Inside a plate the face opens nothing of
 * its own, the size of the "+N" plate's faces.
 */
export function ChampName({ face, name }: { face: RosterChamp | ArtFace; name?: string }) {
  const t = useT();
  const said = name ?? faceName(t, face);
  return (
    <Box
      component="span"
      data-champ-name=""
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        verticalAlign: "middle",
        maxWidth: "100%",
      }}
    >
      <ChampFace champ={face} name={said} source={{ k: "noCard", why: "inPlate" }} menu={false}>
        {isRosterChamp(face) ? (
          <ChampAvatar champ={face} size={CONTROLS.teamPlate.face} />
        ) : (
          <ArtAvatar face={face} size={CONTROLS.teamPlate.face} />
        )}
      </ChampFace>
      <Box component="span" sx={{ ...NAME_LOOK, minWidth: 0 }}>
        {said}
      </Box>
    </Box>
  );
}

export function isRosterChamp(c: RosterChamp | ArtFace): c is RosterChamp {
  return "grade" in c;
}

/** The portrait of a champion known by type alone: the shipped art in her
 *  rarity's frame, no stars (those are a copy's, and today's would be wrong
 *  on a past battle). It looks her rarity up ITSELF: left to the callers, most
 *  lists forgot it and drew every champion in one plain frame. The same box as
 *  `ChampAvatar`'s so a strip mixing the two lines up. */
export function ArtAvatar({
  face,
  size,
  copy = false,
}: {
  face: ArtFace;
  size: number;
  /** As `ChampAvatar`'s: no name stands beside it, so it says which copy. */
  copy?: boolean;
}) {
  const alt = face.name ?? String(face.typeId);
  const known = useHeroRow(face.typeId)?.rarity;
  const rarity = face.rarity ?? known;
  const frame = (
    <Box
      data-portrait=""
      sx={{
        width: avatarFrame(size),
        height: avatarFrame(size),
        flexShrink: 0,
        ...ROUNDED,
        borderWidth: CONTROLS.avatar.ring,
        borderStyle: "solid",
        borderColor: (rarity && RARITY_COLORS[rarity]) || "divider",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* face-card: the portrait primitive (ArtAvatar); each caller owns the hover */}
      <GameIcon
        kind="hero"
        id={face.typeId}
        size={size}
        fallback={alt.slice(0, 2)}
        alt={alt}
        framed
      />
    </Box>
  );
  if (!copy || face.id == null) return frame;
  return (
    <Box sx={{ position: "relative", flexShrink: 0 }}>
      {frame}
      <OwnCopyBadge id={face.id} typeId={face.typeId} face={size} />
    </Box>
  );
}

/** The SFC star row — gold rank stars, ascended ones purple from the left,
 *  and awakened ones red over those — overhanging the top edge of a
 *  `position: relative` icon box. Champ avatars and the optimizer's gear icon
 *  boxes share this one renderer; GEAR has no awakening, which is why that
 *  layer is optional rather than a third required count. */
export function StarRow({
  count,
  ascended,
  awakened = 0,
  size = CONTROLS.avatar.starFont,
  outOf,
  hollowColor,
}: {
  count: number;
  ascended: number;
  /** Awakening rank 0..6 (a champion's `blessingGrade`). Nests INSIDE
   *  `ascended` — the game never awakens past the ascension — so it simply
   *  recolours the leftmost stars again. */
  awakened?: number;
  /** Star glyph size (px); overlap and lift scale with it, so a smaller
   *  row (the 3×3 gear map) keeps the same shape. */
  size?: number;
  /** Places in the row: the ones past `count` are drawn hollow (a soul's
   *  grade reads "5 of 6"). Default: `count`. */
  outOf?: number;
  hollowColor?: string;
}) {
  if (count <= 0) return null;
  const places = Math.max(count, outOf ?? count);
  const k = size / CONTROLS.avatar.starFont;
  return (
    <Box
      sx={{
        position: "absolute",
        top: Math.round(CONTROLS.avatar.starLift * k),
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        pointerEvents: "none",
      }}
    >
      {Array.from({ length: places }, (_, i) => {
        const Glyph = i < count ? StarRounded : StarBorderRounded;
        return (
          <Glyph
            key={i}
            sx={{
              fontSize: size,
              // Innermost layer wins: awakened (red) over ascended (purple)
              // over rank (gold).
              color:
                i >= count
                  ? hollowColor
                  : i < awakened
                    ? STAR_COLORS.awakening
                    : i < ascended
                      ? STAR_COLORS.ascension
                      : STAR_COLORS.rank,
              ml: i === 0 ? undefined : `${Math.round(CONTROLS.avatar.starOverlap * k)}px`,
              // Black separation halo so stars read over any art (SFC's
              // star treatment on gear cards).
              filter: "drop-shadow(0 0 1.5px rgba(0,0,0,0.85))",
            }}
          />
        );
      })}
    </Box>
  );
}
