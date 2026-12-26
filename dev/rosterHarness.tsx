// Standalone visual harness for the roster filter bar + portrait grid
// (dev-only, not shipped) — renders both over mock rows so the three-place
// filter and the grid cells can be screenshotted without the game bridge.
// Open dev/rosterHarness.html.
//
// Avatars resolve through the bridge, so in a plain browser every cell shows
// its fallback — which is the worst-case layout worth checking (nothing may
// shift once real portraits land).
import { useMemo } from "react";
import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { ThemeProvider } from "@mui/material/styles";
import theme from "../src/theme";
import type { RosterChamp } from "../src/api";
import { rosterShortName } from "../src/rosterPicker";
import { FilterBar } from "../src/components";
import { useFilterSet } from "../src/filters/core";
import { CHAMP_DIMS, CHAMP_SECTIONS, champFilterCtx } from "../src/filters/champDims";
import { champLocation, CHAMP_LOCATION_LABEL, EMPTY_TAGS } from "../src/optimizer/model";
import heroCorpus from "../docs/reference/data/hero-affinities.json";

type HeroEntry = {
  id: number;
  name: string | null;
  shortName: string | null;
  affinity: string | null;
  faction: string | null;
  rarity: string | null;
};

// Names come from the REAL hero corpus (the same embedded manifest the app
// reads), not a hand-written list: a fixture of names would drift from the
// game and would be exactly the map the shortName helper exists to avoid.
//
// Sorted by the length of what the grid ACTUALLY RENDERS — the short name,
// or the full one where the corpus only carries an unlocalized placeholder
// (119 of those, which the helper rejects). Sorting by full-name length
// instead misses the real worst cases: the longest displayed labels reach 20
// characters and carry a "●" separator, and those are what the reserved
// two-line band has to survive.
const CORPUS = (heroCorpus as unknown as { heroes?: HeroEntry[] }).heroes ?? [];
const displayed = (h: HeroEntry) =>
  rosterShortName({ shortName: h.shortName, name: h.name, typeId: h.id } as RosterChamp);
const SAMPLE = [...new Map(CORPUS.map((h) => [displayed(h), h])).values()]
  .sort((a, b) => displayed(b).length - displayed(a).length)
  .slice(0, 40);

// A roster shaped like a real account: far more in the reserve than in the
// collection (measured live: 368 / 381 / 931).
const ROWS: RosterChamp[] = Array.from({ length: 120 }, (_, i) => {
  const where = i % 10;
  const hero = SAMPLE[i % SAMPLE.length];
  return {
    id: 1000 + i,
    typeId: hero.id,
    baseId: hero.id,
    name: hero.name,
    shortName: hero.shortName,
    affinity: hero.affinity,
    faction: hero.faction,
    rarity: hero.rarity,
    ascension: 6,
    grade: (i % 6) + 1,
    level: 60,
    empower: i % 5 === 0 ? 1 : 0,
    blessingGrade: 0,
    blessingId: 0,
    marker: 0,
    inStorage: where >= 2 && where < 5,
    inReserve: where >= 5,
    locked: false,
  } satisfies RosterChamp;
});

function counts(rows: RosterChamp[]) {
  const by = { collection: 0, vault: 0, reserve: 0 };
  for (const r of rows) by[champLocation(r)]++;
  return by;
}

const FILTER_ROWS = ROWS.map((row) => ({ row, tags: [], equip: null }));

function Harness() {
  const ctx = useMemo(() => champFilterCtx(FILTER_ROWS, EMPTY_TAGS, [], (m) => `tag #${m}`), []);
  const filter = useFilterSet("harness", CHAMP_DIMS, CHAMP_SECTIONS, ctx, FILTER_ROWS);
  const shown = FILTER_ROWS.filter(filter.predicate).map((r) => r.row);
  const all = counts(ROWS);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        data-mui-color-scheme="dark"
        sx={{ p: 3, bgcolor: "background.default", minHeight: "100vh" }}
      >
        <Stack spacing={2}>
          <FilterBar
            chips={filter.chips}
            summary={`${shown.length} of ${ROWS.length} shown — collection ${all.collection} · vault ${all.vault} · reserve ${all.reserve}`}
            onClearAll={filter.clearAll}
          >
            {filter.renderPanel()}
          </FilterBar>
          {/* The grid's own cell layout, mirrored here (the real one lives
              inside ChampTable, which needs the whole account store). */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, 76px)",
              gap: "8px",
              justifyContent: "start",
            }}
          >
            {shown.slice(0, 48).map((row) => (
              <Stack
                key={row.id}
                sx={{
                  width: 92,
                  height: 92,
                  alignItems: "center",
                  borderRadius: 0.75,
                  border: 1,
                  borderColor: "transparent",
                  "&:hover": { bgcolor: "action.hover" },
                }}
              >
                <Box
                  sx={{
                    width: 56,
                    height: 56,
                    borderRadius: 0.5,
                    bgcolor: "action.selected",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <Typography variant="hint">{row.grade}★</Typography>
                </Box>
                {/* Mirrors the real cell's reserved name band exactly. */}
                <Box
                  sx={{
                    height: 28,
                    alignSelf: "stretch",
                    minWidth: 0,
                    px: 0.75,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  <Typography
                    variant="hint"
                    component="div"
                    sx={{
                      fontSize: 10,
                      lineHeight: 1.25,
                      textAlign: "center",
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                      overflowWrap: "anywhere",
                      minWidth: 0,
                      maxWidth: "100%",
                    }}
                  >
                    {rosterShortName(row)}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Box>
          <Typography variant="note">
            Locations present in the shown set:{" "}
            {[...new Set(shown.map((r) => CHAMP_LOCATION_LABEL[champLocation(r)]))].join(", ") ||
              "none"}
          </Typography>
        </Stack>
      </Box>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
