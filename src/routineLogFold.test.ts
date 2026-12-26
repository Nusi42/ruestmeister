/**
 * The Today card's folds (`src/routineLogFold.ts`): the same battle in a row,
 * with its notes, is one fold from two battles up.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { LegLine } from "./routineRun";
import { foldStreaks } from "./routineLogFold";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`routineLogFold: ${what}`);
};

const battle = (atMs: number, won = true, text = "Den 10", heroIds = [1, 2]): LegLine => ({
  atMs,
  text,
  heroIds,
  won,
});
const note = (atMs: number): LegLine => ({ atMs, text: "New gear", heroIds: [] });
const kinds = (lines: LegLine[]) =>
  foldStreaks("s", lines, (l) => l).map((x) => (x.k === "fold" ? `fold${x.items.length}` : "line"));

{
  const out = foldStreaks(
    "s",
    [battle(1), note(2), battle(3, false), note(4), battle(5)],
    (l) => l,
  );
  ok(out.length === 1 && out[0]!.k === "fold", "three battles and their notes: one fold");
  const f = out[0]!;
  if (f.k === "fold") {
    ok(f.battles === 3 && f.won === 2, "counts the battles and the wins");
    ok(f.key === "s-1" && f.lastMs === 5, "keyed by its oldest line, timed by its newest");
    ok(f.head.atMs === 5, "the newest battle heads it");
  }
}
ok(kinds([battle(1), note(2)]).join() === "line,line", "one battle stays as it is");
ok(kinds([note(0), battle(1), battle(2)]).join() === "line,fold2", "a note before stands alone");
ok(
  kinds([battle(1), battle(2), battle(3, true, "Den 11"), battle(4, true, "Den 11")]).join() ===
    "fold2,fold2",
  "another stage starts another streak",
);
ok(
  kinds([battle(1), battle(2, true, "Den 10", [1, 3])]).join() === "line,line",
  "another team is another battle",
);
{
  // A key leg's words name no stage: the stage itself tells them apart.
  const tile = (atMs: number, stageId: number): LegLine => ({
    ...battle(atMs, true, "Grim Forest · Hard", []),
    stageId,
  });
  ok(
    kinds([tile(1, 7001), tile(2, 7002), tile(3, 7002)]).join() === "line,fold2",
    "another stage under the same words is another battle",
  );
}
