/**
 * The wait between two battle starts (`src/battleGap.ts`): the battle and the
 * work after it count toward it.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { gapLeftMs } from "./battleGap";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`battleGap: ${what}`);
};

ok(gapLeftMs(30, 1_000, 1_000) === 30_000, "started just now: the whole gap");
ok(gapLeftMs(30, 1_000, 21_000) === 10_000, "only what the battle left");
ok(gapLeftMs(5, 1_000, 9_000) === 0, "a battle longer than the gap: no wait");
ok(gapLeftMs(0, 1_000, 1_000) === 0, "0 seconds: no wait");
ok(gapLeftMs(30, 0, 1_000) === 0, "nothing started yet: no wait");
