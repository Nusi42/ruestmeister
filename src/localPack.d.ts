/** What the build found in the local pack (`scripts/lib/local-pack.mjs`). */
declare module "virtual:local-pack" {
  /** Kind → picture name → its URL; empty kinds without a pack. */
  export const art: Record<string, Record<string, string>>;
  /** The game's gear slot symbols by slot name, or null. */
  export const slotGlyphs: Record<string, { viewBox: string; path: string }> | null;
}
