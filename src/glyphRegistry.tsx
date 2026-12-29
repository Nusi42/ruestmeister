/**
 * THE MEANING_GLYPHS — one picture per meaning, app-wide (`docs/ui-rules.md`, "A
 * glyph before a word"). A state, a side, a place, a unit or an outcome that
 * comes back on a page is drawn as its glyph here, never as its word: the word
 * is the glyph's hover and its spoken name. The verbs' icons are the other
 * registry (`MENU_ICONS`, `menuIcons.tsx`); `glyphs.test.ts` holds that no
 * icon means two things across both.
 *
 * Kept free of app imports at the top level: `menuIcons.tsx` (which
 * `components.tsx` imports) draws the place glyphs from here, so this file's
 * constants must stand before `components.tsx` has run. `IconLabel` is only
 * read inside a render.
 */
import type { ComponentType, ReactNode } from "react";
import Box from "@mui/material/Box";
import SvgIcon, { type SvgIconProps } from "@mui/material/SvgIcon";
import ApartmentRounded from "@mui/icons-material/ApartmentRounded";
import BoltRounded from "@mui/icons-material/BoltRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DiamondRounded from "@mui/icons-material/DiamondRounded";
import EmojiEventsRounded from "@mui/icons-material/EmojiEventsRounded";
import ForestRounded from "@mui/icons-material/ForestRounded";
import FortRounded from "@mui/icons-material/FortRounded";
import Groups3Rounded from "@mui/icons-material/Groups3Rounded";
import HideSourceRounded from "@mui/icons-material/HideSourceRounded";
import LocationCityRounded from "@mui/icons-material/LocationCityRounded";
import Microsoft from "@mui/icons-material/Microsoft";
import MilitaryTechRounded from "@mui/icons-material/MilitaryTechRounded";
import MotionPhotosAutoRounded from "@mui/icons-material/MotionPhotosAutoRounded";
import PanToolRounded from "@mui/icons-material/PanToolRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import RepeatRounded from "@mui/icons-material/RepeatRounded";
import ReplayRounded from "@mui/icons-material/ReplayRounded";
import SaveRounded from "@mui/icons-material/SaveRounded";
import ScienceRounded from "@mui/icons-material/ScienceRounded";
import ShieldRounded from "@mui/icons-material/ShieldRounded";
import SmartToyRounded from "@mui/icons-material/SmartToyRounded";
import SportsMmaRounded from "@mui/icons-material/SportsMmaRounded";
import TimerOutlined from "@mui/icons-material/TimerOutlined";
import UpdateDisabledRounded from "@mui/icons-material/UpdateDisabledRounded";
import WhatshotRounded from "@mui/icons-material/WhatshotRounded";
import { IconLabel, plainName, useInPlate } from "./components";
import { CONTROLS, TABULAR } from "./theme";
import { useT, type I18nKey } from "./i18n";

/** Two crossed swords: the opponent, and a battle against them. */
export function SwordsIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path
        d="M4 4l11 11M13 17l4-4M15 15l4.5 4.5M20 4L9 15M7 13l4 4M9 15l-4.5 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </SvgIcon>
  );
}

/** A share of a circle, filled from twelve o'clock: a win chance. `share` is
 *  0..1; without one the ring is a plain track. */
export function ChanceRing({ share, ...props }: SvgIconProps & { share?: number }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  const s = Math.max(0, Math.min(1, share ?? 0));
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="var(--mui-palette-divider)"
        strokeWidth={3.2}
      />
      <circle
        cx="12"
        cy="12"
        r={r}
        fill="none"
        stroke="var(--mui-palette-primary-main)"
        strokeWidth={3.2}
        strokeDasharray={`${c * s} ${c}`}
        transform="rotate(-90 12 12)"
      />
    </SvgIcon>
  );
}

/** Each side's colour: the same in the draft, the battle's tables and bars,
 *  and the edge of each team's faces. */
export const SIDE_COLOR = { ours: "primary.main", theirs: "warning.main" } as const;

type GlyphDef = {
  Icon: ComponentType<SvgIconProps & { share?: number }>;
  /** The glyph's NAME: its hover's title and its spoken name. */
  label: I18nKey;
  color?: string;
};

/** A place a step or a fight is at: its glyph and its name. */
export const PLACE_GLYPHS = {
  classicArena: { Icon: EmojiEventsRounded, label: "routine.addClassic" },
  tagTeamArena: { Icon: Groups3Rounded, label: "routine.addTagTeam" },
  liveArena: { Icon: BoltRounded, label: "keyLeg.liveArena" },
  clanBoss: { Icon: ShieldRounded, label: "keyLeg.clanBoss" },
  factionWars: { Icon: FortRounded, label: "keyLeg.factionWars" },
  doomTower: { Icon: ApartmentRounded, label: "keyLeg.doomTower" },
  cursedCity: { Icon: LocationCityRounded, label: "keyLeg.cursedCity" },
  grimForest: { Icon: ForestRounded, label: "keyLeg.grimForest" },
  ironTwins: { Icon: SmartToyRounded, label: "keyLeg.ironTwins" },
} as const satisfies Record<string, GlyphDef>;

export const MEANING_GLYPHS = {
  against: { Icon: SwordsIcon, label: "routine.vs", color: SIDE_COLOR.theirs },
  won: { Icon: CheckRounded, label: "teamMode.won", color: "success.main" },
  lost: { Icon: CloseRounded, label: "teamMode.lost", color: "error.main" },
  mixed: { Icon: RemoveRounded, label: "archive.mixedOutcome" },
  winChance: { Icon: ChanceRing, label: "mark.winChance" },
  power: { Icon: SportsMmaRounded, label: "book.teamPower" },
  turns: { Icon: ReplayRounded, label: "book.colTurns" },
  boss: { Icon: WhatshotRounded, label: "fightSeed.bossBadge", color: "warning.main" },
  byHand: { Icon: PanToolRounded, label: "arena.byHand" },
  leftOut: { Icon: HideSourceRounded, label: "arena.leftOut" },
  tooOld: { Icon: UpdateDisabledRounded, label: "arena.tooOld" },
  testBattle: { Icon: ScienceRounded, label: "arena.testBattle" },
  auto: { Icon: MotionPhotosAutoRounded, label: "routine.chipAuto" },
  battleTime: { Icon: TimerOutlined, label: "mark.battleTime" },
  retries: { Icon: RepeatRounded, label: "battleRun.retries" },
  saved: { Icon: SaveRounded, label: "teams.colSaved" },
  inRelic: { Icon: DiamondRounded, label: "mark.inRelic" },
  best: { Icon: MilitaryTechRounded, label: "book.bestOfColumn", color: "primary.main" },
  windows: { Icon: Microsoft, label: "mark.windows" },
  ...PLACE_GLYPHS,
} as const satisfies Record<string, GlyphDef>;

export type GlyphName = keyof typeof MEANING_GLYPHS;

/**
 * A meaning as its glyph, with its word on hover and as its spoken name.
 * `words` replaces the bare name where the glyph carries a value ("Win
 * chance 77%", from the key the word stood in before); `value` is drawn
 * after the glyph ("77%", "×3"); `share` fills a ring.
 */
export function Glyph(props: {
  of: GlyphName;
  value?: ReactNode;
  words?: string;
  detail?: ReactNode;
  share?: number;
  /** Colour of the glyph; the registry's, else the text's. */
  color?: string;
  /** Tint the glyph: a mark on most rows of a list. */
  quiet?: boolean;
  /** No hover of its own: it stands inside another hover (`useInPlate`), or
   *  its row's hover already says it. The spoken name stays. */
  bare?: boolean;
  /** A piece of a whole that names itself (a won-and-lost tally): no hover
   *  and no name of its own, so it never reads as one battle's mark. */
  part?: boolean;
}) {
  const t = useT();
  const inPlate = useInPlate();
  const g: GlyphDef = MEANING_GLYPHS[props.of];
  const words = props.words ?? t(g.label);
  const body = (
    <Box
      component="span"
      role={props.part ? undefined : "img"}
      aria-label={props.part ? undefined : plainName(words)}
      data-glyph={props.of}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: CONTROLS.moves.tmGap,
        whiteSpace: "nowrap",
        flex: "0 0 auto",
        verticalAlign: "middle",
      }}
    >
      <g.Icon
        share={props.share}
        sx={{
          fontSize: CONTROLS.moves.tmGlyph,
          color: props.color ?? g.color ?? "text.secondary",
          opacity: props.quiet ? CONTROLS.statusMarkQuiet : undefined,
        }}
      />
      {props.value != null && (
        <Box component="span" aria-hidden sx={TABULAR}>
          {props.value}
        </Box>
      )}
    </Box>
  );
  if (props.bare || props.part || inPlate) return body;
  return (
    <IconLabel label={words} detail={props.detail}>
      {body}
    </IconLabel>
  );
}

/** A win chance: the ring filled to it and its percent. */
export function ChanceGlyph(props: { pct: number; words: string; bare?: boolean }) {
  const t = useT();
  return (
    <Glyph
      of="winChance"
      share={props.pct / 100}
      value={t("optimizer.percent", { n: props.pct })}
      words={props.words}
      bare={props.bare}
    />
  );
}

/** A count in figures ("3/5", "×7") that stood for words ("3 of 5", "Met 7
 *  times"): the words are its hover and its spoken name. */
export function Figure(props: { text: string; words: string; bare?: boolean }) {
  const inPlate = useInPlate();
  const body = (
    <Box
      component="span"
      role="img"
      aria-label={plainName(props.words)}
      sx={{ whiteSpace: "nowrap", ...TABULAR }}
    >
      {props.text}
    </Box>
  );
  if (props.bare || inPlate) return body;
  return <IconLabel label={props.words}>{body}</IconLabel>;
}
