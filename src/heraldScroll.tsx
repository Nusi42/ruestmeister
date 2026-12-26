/**
 * The About box's head: the anvil, what the name means, and the herald
 * announcing the app — his scroll of titles rolls by without end.
 *
 * Plain text moved by ONE composited transform (no image frames, no timer);
 * it stands only while the box is open. Two copies follow each other, so the
 * turn back to the start is not seen.
 */
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ICON from "../src-tauri/icons/icon.svg";
import { HERALD_TITLES } from "./herald";
import { useT } from "./i18n";
import { HERALD_ANIMATION, HERALD_KEYFRAMES, REDUCED_MOTION } from "./motion";
import { CONTROLS } from "./theme";

const FADE = "linear-gradient(transparent, #000 25%, #000 75%, transparent)";

export function HeraldScroll() {
  const t = useT();
  const scroll = HERALD_TITLES.map((k) => t(k)).join(", ");
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        flexShrink: 0,
        pt: CONTROLS.dialog.bodyTop,
      }}
    >
      <Box component="img" src={ICON} alt="" sx={{ width: CONTROLS.herald.mark, flexShrink: 0 }} />
      <Stack sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="hint">{t("about.nameMeaning")}</Typography>
        <Box
          data-testid="herald"
          sx={{
            ...HERALD_KEYFRAMES,
            height: CONTROLS.herald.window,
            maxWidth: CONTROLS.herald.textW,
            overflow: "hidden",
            maskImage: FADE,
            // Standing still, the whole scroll shows.
            [REDUCED_MOTION]: { height: "auto", maskImage: "none" },
          }}
        >
          <Box sx={{ animation: HERALD_ANIMATION, [REDUCED_MOTION]: { animation: "none" } }}>
            <Typography variant="body" sx={{ fontStyle: "italic", display: "block" }}>
              {scroll}
            </Typography>
            <Typography
              variant="body"
              aria-hidden
              sx={{
                fontStyle: "italic",
                display: "block",
                [REDUCED_MOTION]: { display: "none" },
              }}
            >
              {scroll}
            </Typography>
          </Box>
        </Box>
      </Stack>
    </Stack>
  );
}
