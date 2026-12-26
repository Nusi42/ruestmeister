// The champion the Champions screen opens ON, handed over by a jump from
// elsewhere (a champion menu's "Show on the Champions screen"). Module state,
// read ONCE by the screen as it mounts — the same handoff the Optimizer's
// `presetOptimizerChampion` makes.
let pending: number | null = null;

export function presetChampionsFocus(heroId: number): void {
  pending = heroId;
}

/** The champion to open on, if a jump named one; clears it. */
export function takeChampionsFocus(): number | null {
  const id = pending;
  pending = null;
  return id;
}
