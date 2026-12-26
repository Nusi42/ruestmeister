// A backend message's values as the user reads them. The backend sends the
// game's own keys as values (SSOT #3: keys and values, never sentences), so
// a value that has a shown name is named here, once, for every message.

import { difficultyLabel } from "./gameSurface";

/** `params` with a `difficulty` — the game's DifficultyId key — shown as
 *  what the game calls it (`Insane` reads Nightmare); a value it does not
 *  know, or one already shown, stays as it is. */
export function shownParams(
  params: Record<string, string> | undefined,
): Record<string, string> | undefined {
  const d = params?.difficulty;
  return d == null ? params : { ...params, difficulty: difficultyLabel(d) };
}
