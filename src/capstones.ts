// Which masteries are capstones: the ones in the deepest row of their tree
// (Helmsmasher, Eagle-Eye, Warmaster, …). Read off the corpus, never assumed to
// be row 6. A leaf module: the PvP rule (providers.ts) needs it below the
// optimizer's model.
import masteryTree from "../docs/reference/data/mastery-tree.json";

type Row = { id: number; tree?: string | null; row?: number | null };
const ROWS = (masteryTree as { masteries: Row[] }).masteries ?? [];

const deepest = new Map<string, number>();
for (const m of ROWS) {
  const tree = m.tree ?? "";
  deepest.set(tree, Math.max(deepest.get(tree) ?? 0, m.row ?? 0));
}

export const CAPSTONE_IDS: ReadonlySet<number> = new Set(
  ROWS.filter((m) => (m.row ?? 0) > 0 && m.row === deepest.get(m.tree ?? "")).map((m) => m.id),
);
