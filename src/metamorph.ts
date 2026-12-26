// A Mythical's second-form skill id is her first-form id wearing `digit` in
// front (SSOT `battle.skillKit._metamorphComment`): Alaz 86301 -> 886301,
// Arne 103001 -> 8103001. Pure and import-free on purpose: the UI
// (`metamorphSplit` in icons.tsx) and scripts/gen-skill-slots.mjs both run
// it, so the rule is written once for JavaScript (Rust's twin is
// `combat::damage::metamorph_split`).

/** A skill id's body and base id: `[2, firstFormId]` for a six- or
 *  seven-digit id leading with `digit`, `[1, id]` for any other — a
 *  five-digit id is always a first body, a seven-digit Chimera id leads
 *  with its form. */
export function splitMetamorphId(digit: number, skillId: number): [number, number] {
  const d = String(digit);
  const s = String(skillId);
  if ((s.length === 6 || s.length === 7) && s.startsWith(d)) return [2, Number(s.slice(d.length))];
  return [1, skillId];
}
