/**
 * The Today card's folds: a step that plays the same
 * battle again and again ("Until stopped") wrote a battle line and a gear
 * line for each, and a day of them buried every other step. A run of those
 * folds into one row.
 *
 * A streak is a step's battle lines in a row with the same words, the same
 * stage and the same champions, with the notes between and after them (the
 * gear each battle brought). The stage counts apart from the words: a key
 * leg's words name only the difficulty and the kind (a Grim Forest tile). Another battle line ends it. Folded only from two battles
 * up: one battle and its note stay as they are.
 */
import type { LegLine } from "./routineRun";

/** One streak of a step's lines, oldest first. */
export type Streak<T> = {
  /** Stable while the streak grows: its oldest line's time. */
  key: string;
  items: T[];
  /** The newest battle line: the fold row's words, faces and team. */
  head: LegLine;
  battles: number;
  won: number;
  /** When the streak's newest line was written. */
  lastMs: number;
};

const sameBattle = (a: LegLine, b: LegLine) =>
  a.text === b.text &&
  a.stageId === b.stageId &&
  a.heroIds.length === b.heroIds.length &&
  a.heroIds.every((id, i) => id === b.heroIds[i]);

const isBattle = (l: LegLine) => l.won !== undefined;

/** ONE step's lines, oldest first, as they stand and as streaks. `lineOf`
 *  reads an item's line; `stepId` keeps keys apart between steps. */
export function foldStreaks<T>(
  stepId: string,
  items: readonly T[],
  lineOf: (x: T) => LegLine,
): ({ k: "line"; item: T } | ({ k: "fold" } & Streak<T>))[] {
  const out: ({ k: "line"; item: T } | ({ k: "fold" } & Streak<T>))[] = [];
  let run: T[] = [];
  let head: LegLine | null = null;
  const flush = () => {
    const battles = run.filter((x) => isBattle(lineOf(x)));
    if (head && battles.length >= 2) {
      out.push({
        k: "fold",
        key: `${stepId}-${lineOf(run[0]!).atMs}`,
        items: run,
        head: lineOf(battles[battles.length - 1]!),
        battles: battles.length,
        won: battles.filter((x) => lineOf(x).won === true).length,
        lastMs: Math.max(...run.map((x) => lineOf(x).atMs)),
      });
    } else for (const item of run) out.push({ k: "line", item });
    run = [];
    head = null;
  };
  for (const item of items) {
    const l = lineOf(item);
    if (!isBattle(l)) {
      // A note before any battle stands alone; after one, it is that battle's.
      if (head) run.push(item);
      else out.push({ k: "line", item });
      continue;
    }
    if (head && !sameBattle(head, l)) flush();
    head = l;
    run.push(item);
  }
  flush();
  return out;
}
