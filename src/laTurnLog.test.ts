/**
 * The `[la turn]` lines (`src/laTurnLog.ts`): what each says, on made-up
 * turns — a cast that landed, one the game played another skill for, a cast
 * not applied in time that the game's Auto took, and the battle's start.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { laStartLine, laTurnLine, liveTurnClockS, type LaTurn } from "./laTurnLog";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`laTurnLog: ${what}`);
};
const eq = (got: string, want: string) => ok(got === want, `\n got  ${got}\n want ${want}`);

const KIT = [101, 102, 103];
const turn: LaTurn = {
  turn: 3,
  seenMs: 21_400,
  clockS: 15,
  sent: { a: 2, skillTypeId: 102, ms: 12_480 },
  end: "cast",
};

eq(
  laTurnLine(turn, 102, KIT),
  "[la turn] turn 3 · seen +21.4s · clock 15s · sent A2 +12.5s · used A2 · landed",
);
// Applied, but the recording shows another skill: the game's AI was first.
eq(
  laTurnLine(turn, 101, KIT),
  "[la turn] turn 3 · seen +21.4s · clock 15s · sent A2 +12.5s · used A1 · NOT landed",
);
// No row in the recording yet: applied is all that is known.
eq(
  laTurnLine(turn, null, KIT),
  "[la turn] turn 3 · seen +21.4s · clock 15s · sent A2 +12.5s · used ? · applied",
);
// Not applied in time; the game's Auto played the turn, its reason kept.
eq(
  laTurnLine(
    { ...turn, refused: 1, end: "missed", detail: "not waiting for input — no cast attempted" },
    103,
    KIT,
  ),
  "[la turn] turn 3 · seen +21.4s · clock 15s · refused 1 · sent A2 +12.5s · used A3 · missed: not waiting for input — no cast attempted",
);
// A plan's Auto: nothing searched, nothing sent; a skill outside the kit by id.
eq(
  laTurnLine({ turn: 9, seenMs: 305_000, clockS: 10, end: "auto" }, 5, KIT),
  "[la turn] turn 9 · seen +305.0s · clock 10s · used skill 5 · auto",
);

eq(laStartLine(1_200, 1, 16_800), "[la turn] start · HUD +1.2s · first turn of ours 1 seen +16.8s");
eq(laStartLine(null, 2, 900), "[la turn] start · HUD ? · first turn of ours 2 seen +0.9s");

// The turn clock shortens as the battle drags on.
ok(liveTurnClockS(0) === 15, "a fresh battle gives 15 s a turn");
ok(liveTurnClockS(299) === 15 && liveTurnClockS(300) === 10, "10 s from 5 minutes");
ok(liveTurnClockS(601) === 8, "8 s from 10 minutes");
