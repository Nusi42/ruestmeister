// The app's glyph catalog and its picker — ported from the Sellfile
// Creator's (`metasetIcons.ts` + `GlyphPicker.tsx`) for
// the same reason the colour field was ported before it: a user who names a
// thing wants to RECOGNISE it later, and one character does that faster than
// reading a name off a list.
//
// Deliberately simpler than SFC's in one way, and it is a choice:
//
//   · The catalog is a FLAT list, not emoji/monochrome PAIRS. SFC pairs them
//     so it can fall back per browser; this app runs on the platform's own
//     font stack (see `FONTS` in theme.ts), so the emoji always renders. The
//     monochrome faces are still offered — as picks in
//     their own right, for a user who wants a mark rather than a picture.
//   · The CHARACTER is stored, not a catalog id. SFC needs an id to re-resolve
//     which of its two faces to draw; there is only one here, so storing the
//     glyph itself keeps the config hand-readable and means a catalog edit can
//     never orphan something the user already picked.
//
// The catalog is what the picker OFFERS, never a closed set the stored value
// must belong to: anything already saved is drawn as-is.
import { useState } from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { IconLabel, TileToggle, WrapRow, AnchoredPanel } from "./components";
import { CONTROLS } from "./theme";
import { useT } from "./i18n";

/** Chosen for a gear/roster app: what a filter tends to be ABOUT — a slot, a
 *  stat, a verdict, a place, a rank — plus enough neutral marks to tell a
 *  dozen saved filters apart at a glance. */
export const GLYPHS: readonly string[] = [
  // Weapons and gear
  "⚔️",
  "🛡️",
  "🪓",
  "🏹",
  "🗡️",
  "🔨",
  "🪖",
  "👑",
  "🥾",
  "💍",
  "📿",
  "🎒",
  "📦",
  // Magic and elements
  "🪄",
  "🔮",
  "📜",
  "🧙",
  "⚡",
  "🔥",
  "❄️",
  "💧",
  "🪨",
  "🌟",
  "✨",
  "⭐",
  "🌙",
  "☀️",
  // Marks and verdicts
  "🎯",
  "🚩",
  "🏆",
  "📈",
  "⚙️",
  "🧭",
  "🗺️",
  "⏳",
  "🔒",
  "🔑",
  "🗝️",
  "🔳",
  "◆",
  // Economy
  "💎",
  "🪙",
  "💰",
  "♻️",
  "🗑️",
  "💩",
  // Life and death
  "❤️",
  "🩹",
  "🧪",
  "💉",
  "💊",
  "🩺",
  "🏥",
  "🚑",
  "🤝",
  "💀",
  "☠️",
  "🐉",
  "🦾",
  // Colours — a dozen saved filters told apart with no meaning attached
  "🔴",
  "🟠",
  "🟡",
  "🟢",
  "🔵",
  "🟣",
  // Monochrome — the Sellfile Creator's quieter faces, for a user who wants
  // a mark rather than a picture
  "⚔",
  "⛨",
  "⛏",
  "➹",
  "†",
  "⚒",
  "⛑",
  "♛",
  "⚑",
  "◎",
  "☛",
  "⚗",
  "✎",
  "✧",
  "◇",
  "♘",
  "♨",
  "❄",
  "☇",
  "☂",
  "▧",
  "☠",
  "✦",
  "☾",
  "☀",
  "⚿",
  "⍟",
  "⧗",
  "⌖",
  "☤",
  "✚",
  "℞",
  "⚕",
  "♻",
  "🗑︎",
  "☣",
  "╂",
  "⋈",
  "♗",
  "✶",
  "¤",
  "$",
  "⊙",
  "♔",
  "⚙",
  "⇗",
  "♥",
  "▤",
  "▦",
  "⊡",
  "➶",
  // Numbers 0–16, and 42
  "⓪",
  "①",
  "②",
  "③",
  "④",
  "⑤",
  "⑥",
  "⑦",
  "⑧",
  "⑨",
  "⑩",
  "⑪",
  "⑫",
  "⑬",
  "⑭",
  "⑮",
  "⑯",
  "㊷",
];

/** What is drawn for something with no glyph of its own: the name's first
 *  character, the way this app has always stood in for missing art
 *  (`IconPlaceholder`). An empty name cannot be saved, so the bullet is a
 *  belt-and-braces last resort. */
export function letterGlyph(name: string): string {
  return ([...name.trim()][0] ?? "•").toUpperCase();
}

/**
 * Pick a glyph, or clear back to the name's letter.
 *
 * The face is the glyph itself at the app's interactive height, so the
 * control shows exactly what the thing will look like where it is used.
 */
export function GlyphPicker({
  value,
  name,
  onChange,
}: {
  /** The chosen glyph, or "" for none — then the name's letter is drawn. */
  value: string;
  /** What the letter fallback is derived from, and what the hover names. */
  name: string;
  onChange: (glyph: string) => void;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const shown = value || letterGlyph(name);
  return (
    <>
      <IconLabel label={t("glyph.icon")} detail={t("glyph.iconDetail")}>
        <IconButton
          aria-label={t("glyph.iconFor", { name })}
          onClick={(e) => setAnchor(e.currentTarget)}
        >
          <Box component="span" aria-hidden>
            {shown}
          </Box>
        </IconButton>
      </IconLabel>
      <AnchoredPanel anchorEl={anchor} onClose={() => setAnchor(null)} label={t("glyph.icon")}>
        <Stack
          spacing={CONTROLS.gap.wrap}
          sx={{ p: CONTROLS.gap.section, width: CONTROLS.slots.glyphGrid }}
        >
          <WrapRow>
            {GLYPHS.map((g) => (
              <TileToggle
                key={g}
                value={g}
                selected={g === value}
                onChange={() => {
                  // Picking the one already chosen clears it — the same
                  // toggle-off gesture every tile wall in this app has.
                  onChange(g === value ? "" : g);
                  setAnchor(null);
                }}
              >
                <Box component="span" aria-label={t("glyph.iconNamed", { glyph: g })}>
                  {g}
                </Box>
              </TileToggle>
            ))}
          </WrapRow>
          <Typography variant="hint">
            {value ? t("glyph.clickAgain") : t("glyph.noIcon", { letter: letterGlyph(name) })}
          </Typography>
        </Stack>
      </AnchoredPanel>
    </>
  );
}
