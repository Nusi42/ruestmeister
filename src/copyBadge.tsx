// The number on a portrait that says WHICH COPY of a champion it is — the one
// drawing of it, on every portrait and on every face of a battle plan. ONLY
// where no name stands beside the portrait: the name carries it already.
import Box from "@mui/material/Box";
import { roman, useCopyMarks, type CopyMark } from "./copyMarks";
import { CONTROLS, FONTS } from "./theme";

/** On the portrait's bottom-right corner, which nothing else takes there.
 *  `face` = the portrait's size (px); the host is `relative`. `bare` = only
 *  while its table hides the names (`data-name-off`). Not read aloud: the
 *  face's own label names her, number included. */
export function CopyBadge({
  mark,
  face,
  bare = false,
}: {
  mark: CopyMark;
  face: number;
  bare?: boolean;
}) {
  const B = CONTROLS.copyBadge;
  const size = Math.round(Math.max(B.min, Math.min(B.max, face * B.share)));
  return (
    <Box
      aria-hidden
      data-copy-mark={roman(mark.n)}
      data-copy-bare={bare || undefined}
      sx={{
        position: "absolute",
        right: -B.out,
        bottom: -B.out,
        minWidth: size,
        height: size,
        px: `${B.pad}px`,
        boxSizing: "border-box",
        display: bare ? "none" : "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: CONTROLS.microRadius,
        bgcolor: CONTROLS.champBadgeRow.bg,
        border: CONTROLS.champBadgeRow.border,
        color: "common.white",
        // Serifs, or a lone "I" reads as a bar.
        fontFamily: FONTS.numeral,
        fontSize: size * B.font,
        fontWeight: 700,
        lineHeight: B.line,
        pointerEvents: "none",
      }}
    >
      {roman(mark.n)}
    </Box>
  );
}

/** The badge of an OWNED copy, drawn only when she has a number. */
export function OwnCopyBadge(props: { id: number; typeId: number; face: number; bare?: boolean }) {
  const mark = useCopyMarks()(props);
  return mark && <CopyBadge mark={mark} face={props.face} bare={props.bare} />;
}
