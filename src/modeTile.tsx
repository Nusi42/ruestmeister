// The MODE TILE: what a team fights, as one glyph with a corner badge
// (stage, floor, tier) — the team rows, the editor header and the Battle
// page's team chip all draw it. The glyph stands in until the game's own
// mode art is served (BACKLOG: mode art).

import type { ReactNode } from "react";
import gameSurface from "./gameSurface";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CastleRounded from "@mui/icons-material/CastleRounded";
import PetsRounded from "@mui/icons-material/PetsRounded";
import { FRAMED, IconLabel } from "./components";
import { useT } from "./i18n";
import { MenuIcon } from "./menuIcons";
import type { FightPlace } from "./plans";
import { placeLabel } from "./fightPlace";
import { CONTROLS } from "./theme";

/** A place the routine's Add step menu lists too wears the icon it has there. */
function modeGlyph(place: FightPlace, size: number = CONTROLS.actionGlyph): ReactNode {
  const sx = { fontSize: size };
  switch (place.t) {
    case "arena":
      return <MenuIcon of="classicArena" sx={sx} />;
    case "arena3x3":
      return <MenuIcon of="tagTeamArena" sx={sx} />;
    case "liveArena":
      return <MenuIcon of="liveArena" sx={sx} />;
    case "dungeon":
      return <CastleRounded sx={sx} />;
    case "clanBoss":
      return place.boss === "demonLord" ? (
        <MenuIcon of="clanBoss" sx={sx} />
      ) : (
        <PetsRounded sx={sx} />
      );
    case "doomTower":
      return <MenuIcon of="doomTower" sx={sx} />;
    case "grimForest":
      return <MenuIcon of="grimForest" sx={sx} />;
    case "stageArea":
    case "stage":
      return <CastleRounded sx={sx} />;
  }
}

/** The corner badge: stage, floor, difficulty or arena kind — a few
 *  characters, never a word. A difficulty's comes from the SSOT
 *  (`areas.difficultyBadges`, by its ladder key). */
const TIER_BADGE: Readonly<Record<string, string>> = gameSurface.areas.difficultyBadges;

function modeBadge(place: FightPlace): string {
  switch (place.t) {
    case "arena":
      return "";
    case "arena3x3":
      return "3v3";
    case "liveArena":
      return "LA";
    case "dungeon":
      return String(place.stage);
    case "clanBoss":
      return TIER_BADGE[place.difficulty] ?? place.difficulty.slice(0, 2).toUpperCase();
    case "doomTower":
      return String(place.floor);
    case "grimForest":
      return TIER_BADGE[place.difficulty] ?? place.difficulty.slice(0, 1).toUpperCase();
    case "stageArea":
    case "stage":
      return place.stage == null ? "" : String(place.stage);
  }
}

/** The bare glyph, for a kind chooser — at the action size, like every other
 *  glyph beside a control. A caller that needs a different one passes a theme
 *  token, never a raw value, and adds it to `CONTROLS` first. */
export function ModeGlyph({ place }: { place: FightPlace }) {
  return <>{modeGlyph(place)}</>;
}

export function ModeTile({ place }: { place: FightPlace }) {
  const t = useT();
  const badge = modeBadge(place);
  return (
    <IconLabel label={placeLabel(t, place)}>
      <Box
        sx={{
          width: CONTROLS.strip.mode,
          height: CONTROLS.strip.mode,
          display: "grid",
          // The corner chip sits over the tile's corner, so the glyph keeps
          // to the opposite one and stays readable beside it.
          placeItems: badge ? "start" : "center",
          position: "relative",
          flex: "none",
          color: "text.secondary",
        }}
      >
        {modeGlyph(place, badge ? CONTROLS.strip.mode - 10 : undefined)}
        {badge && (
          <Typography
            variant="label"
            sx={{
              position: "absolute",
              right: 0,
              bottom: 0,
              px: CONTROLS.pad.tight,
              fontSize: CONTROLS.strip.badge,
              lineHeight: CONTROLS.strip.badgeLine,
              bgcolor: "background.default",
              ...FRAMED,
            }}
          >
            {badge}
          </Typography>
        )}
      </Box>
    </IconLabel>
  );
}
