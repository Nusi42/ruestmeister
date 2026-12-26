/**
 * A city or forest leg's stages passed for held gear (`heldStages`): passed
 * on the first walk, picked again once after the background battles end,
 * and passed again when held a second time (the leg walks twice at most);
 * and the stages lost today (`lostToday`). Made-up ids.
 */
import { heldStages, type KeyLegCtx } from "./keyLegRun";
import { decodeLegLog, loseStage, lostToday } from "./routineRun";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`keyLegHeld: ${what}`);
};

const lines: string[] = [];
const ctx = (over: boolean) =>
  ({
    t: (k: string) => k,
    status: () => {},
    note: (s: string) => lines.push(s),
    backgroundOver: () => Promise.resolve(over),
  }) as unknown as KeyLegCtx;

{
  const held = heldStages();
  held.skipOf("Hard").add(1); // lost: stays passed
  held.add("Hard", 2);
  ok(held.skipOf("Hard").has(2), "a held stage is passed on the first walk");
  ok(held.again("Hard") && !held.again("Normal"), "only its difficulty is walked again");

  ok(await held.waitAndRetry(ctx(true)), "held stages: a second walk");
  ok(lines.length === 1, "the second walk is a line of the log");
  ok(!held.skipOf("Hard").has(2) && held.skipOf("Hard").has(1), "only the held stage comes back");
  ok(held.skipOf("Hard").has(5), "a stage never tried stays out of the second walk");

  // Held again on the second walk: passed (the leg walks twice at most).
  held.add("Hard", 2);
  ok(held.skipOf("Hard").has(2), "held twice: passed again");

  const stopped = heldStages();
  stopped.add("Hard", 3);
  ok(!(await stopped.waitAndRetry(ctx(false))) && stopped.stopped, "Stop while waiting ends it");
  ok(!(await heldStages().waitAndRetry(ctx(true))), "nothing held, no wait");

  // The walk: every difficulty, then only the one with a held stage.
  const walked = heldStages();
  const seen: string[] = [];
  for await (const d of walked.walk(ctx(true), ["Normal", "Hard"])) {
    seen.push(d);
    if (seen.length === 2) walked.add("Hard", 4);
  }
  ok(seen.join() === "Normal,Hard,Hard", "the walk takes only the held difficulty again");
}

// A stage lost today stays passed for the rest of the UTC day, per place and
// difficulty, and the next day starts clean — and drops the old ones.
{
  const day = Date.UTC(2026, 11, 1, 9);
  let log = loseStage(decodeLegLog(null), "grimForest", "Hard", 14022101, day);
  log = loseStage(log, "grimForest", "Hard", 14022102, day + 60_000);
  ok(lostToday(log, "grimForest", "Hard", day + 3_600_000).size === 2, "kept the same day");
  ok(!lostToday(log, "grimForest", "Normal", day).size, "kept per difficulty");
  ok(!lostToday(log, "cursedCity", "Hard", day).size, "kept per place");
  ok(!lostToday(log, "grimForest", "Hard", day + 86_400_000).size, "the next day starts clean");
  log = loseStage(log, "cursedCity", "Hard", 1, day + 86_400_000);
  ok(log.lost.length === 1, "a new day's loss drops yesterday's");
}
