// The gear slots' symbols, by the SSOT's slot name (`artifacts.slots` values).
// Drawn by us, plain on purpose: the app has to tell nine slots apart at
// 14 px. A local pack may bring the game's own (`slotGlyphs`). Pure data;
// `SlotIcon` (components.tsx) draws them in the theme's colour.
import { slotGlyphs } from "virtual:local-pack";

export type SlotArt = { viewBox: string; path: string };

const own = (path: string): SlotArt => ({ viewBox: "0 0 24 24", path });

const OWN: Record<string, SlotArt> = {
  Weapon: own(
    "M21 2 L22 3 L21 7 L12 16 L8 12 L17 3 Z M6.5 11 L13 17.5 L11.5 19 L9.3 16.8 L5 21.1 L2.9 19 L7.2 14.7 L5 12.5 Z",
  ),
  Helmet: own(
    "M12 2 C6.5 2 4 6 4 11 V21 H9.5 V15 H7 V12 H17 V15 H14.5 V21 H20 V11 C20 6 17.5 2 12 2 Z",
  ),
  Shield: own(
    "M12 2 C14.5 3.6 17 4.3 20 4.5 V11 C20 16.5 16.5 20 12 22 C7.5 20 4 16.5 4 11 V4.5 C7 4.3 9.5 3.6 12 2 Z",
  ),
  Gauntlets: own(
    "M8 22 V17.5 L3.5 12.5 L5.5 10.5 L8 12.5 V4 H10 V10 H11 V2.5 H13 V10 H14 V3.5 H16 V10 H17 V5.5 H19 V15 L17.5 18 V22 Z",
  ),
  Chestplate: own(
    "M7.5 2.5 L10 5 H14 L16.5 2.5 L22 6.5 L18.5 11 V19.5 L12 22 L5.5 19.5 V11 L2 6.5 Z",
  ),
  Boots: own("M7.5 2 H15 V12 L21 16 V19 H7.5 Z M7.5 20 H21 V22 H7.5 Z"),
  Ring: own(
    "M8 2 H16 L18 4.8 L14.6 8.5 A7 7 0 1 1 9.4 8.5 L6 4.8 Z M12 11 A4 4 0 1 0 12 19 A4 4 0 1 0 12 11 Z",
  ),
  Amulet: own(
    "M4 2 H6 C6.3 7 8.6 10.5 12 10.5 C15.4 10.5 17.7 7 18 2 H20 C19.7 7.3 17.4 11.2 14 12.3 L17 16.5 L12 22 L7 16.5 L10 12.3 C6.6 11.2 4.3 7.3 4 2 Z",
  ),
  Banner: own("M4 2 H20 V4.5 H18 V21 L12 17 L6 21 V4.5 H4 Z"),
};

export const SLOT_ART: Record<string, SlotArt> = { ...OWN, ...slotGlyphs };
