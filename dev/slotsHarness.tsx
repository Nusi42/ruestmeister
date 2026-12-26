// Standalone visual harness for the Slots & ascension tab (dev-only, not
// shipped) — renders SlotsTab over mock settings so the facet layout can be
// screenshotted without the game bridge. Open dev/slotsHarness.html.
import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import Box from "@mui/material/Box";
import { ThemeProvider } from "@mui/material/styles";
import theme from "../src/theme";
import { SlotsTab } from "../src/optimizer/tabs";
import { defaultSettings, type OptimizerSettings } from "../src/optimizer/model";
import { useState } from "react";

function Harness() {
  // Seed a few facet states: a single ascension (boots), a triple ascension
  // (gauntlets: C.DMG · DEF% · SPD), a narrowed main, and defaults.
  const [settings, setSettings] = useState<OptimizerSettings>(() => {
    const s = defaultSettings();
    // Gauntlets: EVERY legal ascension selected → collapses to "all".
    s.slots["3"].ascend = [
      "1:flat",
      "1:pct",
      "2:flat",
      "2:pct",
      "3:flat",
      "3:pct",
      "7:pct",
      "8:pct",
    ];
    // Chest: many mains selected → collapses to "N of M".
    s.slots["2"].mains = ["1:pct", "1:flat", "2:pct", "2:flat", "3:pct"];
    // Weapon (fixed main): THREE ascensions → collapses to "3 of N" (the case
    // that clipped before the limit dropped to 2).
    s.slots["5"].ascend = ["3:pct", "8:pct", "7:pct"];
    s.slots["4"].ascend = ["3:pct", "4:flat"]; // boots: DEF%·SPD (fits, 2)
    s.slots["8"].ascend = ["8:pct", "3:flat"]; // amulet: CDMG·DEF (fits, 2)
    return s;
  });
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        data-mui-color-scheme="dark"
        sx={{ p: 3, bgcolor: "background.default", minHeight: "100vh", maxWidth: 1180 }}
      >
        <SlotsTab
          settings={settings}
          onChange={setSettings}
          championAscension={6}
          data={null}
          championId={null}
          heroOf={() => undefined}
          onSaveTags={() => {}}
        />
      </Box>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
