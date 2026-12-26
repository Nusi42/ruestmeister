// Standalone visual harness for the equip dialog's 3×3 gear map (dev-only,
// not shipped) — renders GearMiniMap in every mark state so the confirm
// dialog's layout can be screenshotted without the game bridge or a live
// account. Open dev/equipGridHarness.html.
//
// The real dialog fetches gear art per piece from the bridge; in a plain
// browser that resolves to the slot-glyph fallback, which is exactly the
// worst-case layout worth checking (nothing may shift when art lands).
import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { ThemeProvider } from "@mui/material/styles";
import theme from "../src/theme";
import { GearMiniMap, type SlotMark } from "../src/optimizer/gearDetail";
import type { AccountData, UiPiece } from "../src/optimizer/model";

const piece = (id: number, slot: number, set: number, level: number): UiPiece => ({
  id,
  slot,
  set,
  rank: 6,
  rarity: 5,
  level,
  ascendLevel: 0,
  locked: false,
  mainKey: null,
  lines: [],
  owner: null,
});

// One piece per slot, mixed sets and levels (the corner badge must not
// collide with the mark badge at either extreme).
const PIECES: UiPiece[] = [
  piece(101, 1, 2, 16),
  piece(102, 2, 2, 12),
  piece(103, 3, 9, 16),
  piece(104, 4, 9, 8),
  piece(105, 5, 2, 16),
  piece(106, 6, 0, 4),
  piece(107, 7, 0, 16),
  piece(108, 8, 0, 0),
  piece(109, 9, 0, 16),
];

const data = { pieces: PIECES } as unknown as AccountData;
const ALL = PIECES.map((p) => p.id);

function Case({
  title,
  marks,
  ids = ALL,
}: {
  title: string;
  marks: Map<number, SlotMark>;
  ids?: number[];
}) {
  return (
    <Stack spacing={1} sx={{ alignItems: "center" }}>
      <Typography variant="label">{title}</Typography>
      <GearMiniMap data={data} pieceIds={ids} marks={marks} scale={2} />
    </Stack>
  );
}

const pending = new Map<number, SlotMark>([
  [1, { badge: "→", tone: "info", pending: true, tip: "Helmet: takes #101 from the vault" }],
  [
    2,
    {
      badge: "→",
      tone: "info",
      pending: true,
      tip: "Chestplate: takes #102 from Kael · frees #999",
    },
  ],
  [5, { badge: "→", tone: "info", pending: true, tip: "Weapon: takes #105 from the vault" }],
]);

const applied = new Map<number, SlotMark>([
  [1, { badge: "✓", tone: "good", tip: "Helmet: equipped #101 from the vault" }],
  [2, { badge: "✕", tone: "bad", tip: "Chestplate: the game did not apply it in time" }],
  [5, { badge: "⋯", tone: "warn", pending: true, tip: "Weapon: not reached" }],
]);

const refused = new Map<number, SlotMark>([
  [7, { badge: "✕", tone: "bad", tip: "the champion needs rank 4 for this slot" }],
]);

function Harness() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        data-mui-color-scheme="dark"
        sx={{ p: 3, bgcolor: "background.default", minHeight: "100vh" }}
      >
        <Stack direction="row" spacing={4} sx={{ flexWrap: "wrap", alignItems: "flex-start" }}>
          <Case title="Before confirm (pending)" marks={pending} />
          <Case title="After applying (mixed)" marks={applied} />
          <Case title="Slot refused up front" marks={refused} />
          <Case title="No marks (plain map)" marks={new Map()} />
          <Case title="Partial build (empty slots)" marks={pending} ids={[101, 102, 105]} />
        </Stack>
      </Box>
    </ThemeProvider>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
