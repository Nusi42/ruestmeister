// "EVEN WHEN WINDOWS IS LOCKED" — the shutdown's tick on the Routine and the
// Farm page (`shutdownLocked`), its name drawn with the Windows logo and
// spoken with its word.

import Box from "@mui/material/Box";
import { Glyph } from "./glyphRegistry";
import { tNodes, useT } from "./i18n";

export function WindowsLockedName() {
  const t = useT();
  return (
    <Box component="span" role="img" aria-label={t("routine.shutdownEven.locked")}>
      {tNodes(
        t,
        "routine.shutdownEven.lockedDrawn",
        {},
        { windows: <Glyph of="windows" part bare /> },
      )}
    </Box>
  );
}
