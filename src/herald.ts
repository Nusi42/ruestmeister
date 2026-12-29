// The herald's scroll: the titles the app is announced with, one per feature
// a user would name. The About box rolls them (`HeraldScroll`), the README's
// banner is drawn from the English ones (`npm run gen:banner`).
//
// A NEW FEATURE EARNS A TITLE, a removed one loses it. "X of the Y", for a
// player who knows the game; the German ones are written, not translated.
import type { I18nKey } from "./i18n";

export const HERALD_TITLES = [
  "about.herald.gear",
  "about.herald.builds",
  "about.herald.substats",
  "about.herald.turnOrder",
  "about.herald.battles",
  "about.herald.sell",
  "about.herald.farm",
  "about.herald.shards",
  "about.herald.relics",
  "about.herald.routines",
  "about.herald.languages",
  "about.herald.agents",
  "about.herald.updates",
  "about.herald.accounts",
  "about.herald.accountFile",
  "about.herald.spreadsheets",
  "about.herald.andSoOn",
] as const satisfies readonly I18nKey[];
