// Dev-only harness rendering the REAL PoolInspectorPanel with generated
// mock data (see inspector-harness.html). Outside src/ on purpose: check:ui
// scans src only, and this page never ships.

import { createRoot } from "react-dom/client";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import theme from "../src/theme";
import { PoolInspectorPanel } from "../src/optimizer/poolInspector";
import { defaultSettings, EMPTY_TAGS } from "../src/optimizer/model";
import type { AccountData, UiPiece, UiStatLine } from "../src/optimizer/model";
import type { DominanceVerdict, PoolPreview } from "../src/api";

// Deterministic pseudo-random so every run reproduces the same layout.
let seed = 42;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];

const SETS = [1, 2, 5, 7, 13, 21, 47, 59, 63];
const MAINS = ["1:pct", "2:pct", "3:pct", "4:flat", "7:pct", "8:pct"];

function makePiece(id: number): UiPiece {
  const slot = 1 + Math.floor(rnd() * 9);
  const subs: UiStatLine[] = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => ({
    stat: Math.floor(rnd() * 8),
    flat: rnd() < 0.5,
    value: 5 + Math.floor(rnd() * 40),
    rolls: Math.floor(rnd() * 4),
    glyph: rnd() < 0.3 ? 3 : 0,
    myth: 0,
    kind: "sub" as const,
  }));
  const mainKey = pick(MAINS);
  const main: UiStatLine = {
    stat: Number(mainKey.split(":")[0]) - 1,
    flat: mainKey.endsWith("flat"),
    value: 100 + Math.floor(rnd() * 400),
    rolls: 0,
    glyph: 0,
    myth: 0,
    kind: "primary" as const,
  };
  return {
    id,
    slot,
    set: rnd() < 0.1 ? 0 : pick(SETS),
    rank: 4 + Math.floor(rnd() * 3),
    rarity: 3 + Math.floor(rnd() * 3),
    level: Math.floor(rnd() * 17),
    ascendLevel: Math.floor(rnd() * 3),
    locked: false,
    mainKey,
    lines: [main, ...subs],
    owner: null,
  };
}

const N = 900;
const pieces: UiPiece[] = Array.from({ length: N }, (_, i) => makePiece(i + 1));

// Verdicts: ~40% beaten (why-axes vs a same-slot survivor), ~15% filtered,
// rest worth searching — every bucket and the why-line render.
const bySlot = new Map<number, UiPiece[]>();
for (const p of pieces) bySlot.set(p.slot, [...(bySlot.get(p.slot) ?? []), p]);
const verdicts: DominanceVerdict[] = [];
const droppedPieces: [number, string][] = [];
for (const p of pieces) {
  const r = rnd();
  if (r < 0.15) {
    droppedPieces.push([p.id, pick(["belowMinLevel", "setExcluded", "mainNotAllowed"])]);
  } else if (r < 0.55) {
    const peers = (bySlot.get(p.slot) ?? []).filter((q) => q.id !== p.id);
    const dom = peers.length > 0 ? pick(peers) : p;
    verdicts.push({
      id: p.id,
      beatenBy: dom.id,
      axes: [0, 3, 7].map((stat) => {
        const own = Math.floor(rnd() * 300);
        return { stat, own, dominator: own + Math.floor(rnd() * 40) };
      }),
    });
  } else {
    verdicts.push({ id: p.id, beatenBy: null, axes: null });
  }
}

const data: AccountData = {
  accountId: "harness",
  label: "harness",
  lastSyncMs: 0,
  gearChangedMs: 0,
  league: "",
  pieces,
  champions: [],
  tags: EMPTY_TAGS,
  lastChampionId: null,
};

const preview: PoolPreview = {
  report: {
    owned: N,
    total: N - droppedPieces.length,
    perSlot: [],
    dropped: {
      slotDisabled: 0,
      ascensionLocked: 0,
      factionLocked: 0,
      setExcluded: 0,
      belowMinLevel: 0,
      ownerExcluded: 0,
      tagProtected: 0,
      mainNotAllowed: 0,
      mainNarrowed: 0,
    },
    droppedPieces: droppedPieces as PoolPreview["report"]["droppedPieces"],
    pieceIds: pieces.map((p) => p.id),
    fixedPieceIds: [],
  },
  reduction: null,
  verdicts,
  combinations: 0,
};

createRoot(document.getElementById("root")!).render(
  <ThemeProvider theme={theme} defaultMode="dark">
    <CssBaseline />
    <PoolInspectorPanel
      data={data}
      heroOf={() => undefined}
      onSaveTags={() => {}}
      preview={preview}
      settings={defaultSettings()}
    />
  </ThemeProvider>,
);
