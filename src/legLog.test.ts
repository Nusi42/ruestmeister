/**
 * `withLegLine` — the routine log keeps each step's lines for the kept days
 * and no longer. Run: `npm run test:unit`.
 */
import { DEFAULT_ROUTINE_LOG_KEEP_DAYS } from "./appConsts";
import { DAY_MS as DAY } from "./timeUnits";
import { decodeLegLog, legLogKeepMs, withLegLine, type LegLog } from "./routineRun";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`withLegLine: ${what}`);
};

const now = 400 * DAY;
const line = (atMs: number, text = "x") => ({ atMs, text, heroIds: [] });
const log: LegLog = {
  legs: {
    a: [line(now - 20 * DAY, "old"), line(now - 2 * DAY, "recent")],
    gone: [line(now - 40 * DAY)],
  },
  runs: {
    r1: {
      startedMs: now - DAY,
      endedMs: now - DAY + 1000,
      steps: { s1: { state: "done", ending: "done", won: 2, lost: 1, points: 9, note: "" } },
    },
  },
  lost: [{ atMs: now, place: "grimForest", difficulty: "Hard", stageId: 1 }],
};

const out = withLegLine(log, "a", line(now, "new"), legLogKeepMs(30));
ok(
  out.legs.a?.map((l) => l.text).join() === "old,recent,new",
  "lines inside the kept days stay, the new one is added last",
);
ok(out.lost.length === 1, "a new line keeps the stages lost today");
ok(out.legs.gone === undefined, "a step with nothing left inside the kept days goes");

const short = withLegLine(log, "a", line(now, "new"), legLogKeepMs(7));
ok(short.legs.a?.map((l) => l.text).join() === "recent,new", "a shorter keep drops older lines");
ok(
  legLogKeepMs(undefined) === DEFAULT_ROUTINE_LOG_KEEP_DAYS * DAY,
  "no setting keeps the shipped default",
);

ok(out.runs.r1?.steps.s1?.won === 2, "a line added keeps every routine's last run");
const back = decodeLegLog(
  JSON.parse(
    JSON.stringify({
      ...out,
      legs: {
        a: [{ ...line(now), won: true, stageId: 7, battleMs: 90_000, turns: 12, gearTeamId: "t1" }],
      },
    }),
  ),
);
ok(back.runs.r1?.endedMs === now - DAY + 1000, "the last run reads back whole");
ok(back.legs.a?.[0]?.stageId === 7, "a battle's stage reads back");
ok(back.legs.a?.[0]?.battleMs === 90_000, "a battle's time reads back");
ok(back.legs.a?.[0]?.turns === 12, "a battle's turns read back");
ok(back.legs.a?.[0]?.gearTeamId === "t1", "the team whose gear a line wore reads back");
ok(decodeLegLog({ legs: {} }).runs !== undefined, "a log stored before runs reads with none");
