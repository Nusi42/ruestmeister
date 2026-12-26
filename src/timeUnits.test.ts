// "Play at…": the next such time of day, today or tomorrow.
import { afterWaitMs, DAY_MS, nextClockMs, sameDay } from "./timeUnits";

const same = (a: unknown, b: unknown, what: string) => {
  if (a !== b) throw new Error(`timeUnits: ${what}: ${String(a)} (want ${String(b)})`);
};

const now = new Date(2026, 11, 15, 14, 30).getTime();
same(nextClockMs("15:00", now), new Date(2026, 11, 15, 15, 0).getTime(), "later today");
same(nextClockMs("14:30", now), new Date(2026, 11, 16, 14, 30).getTime(), "now is tomorrow");
same(nextClockMs("9:05", now), new Date(2026, 11, 16, 9, 5).getTime(), "passed is tomorrow");
same(nextClockMs("24:00", now), null, "no such hour");
same(nextClockMs("12:60", now), null, "no such minute");
same(nextClockMs("", now), null, "empty");
same(nextClockMs("15:00:30", now), new Date(2026, 11, 15, 15, 0, 30).getTime(), "to the second");
same(nextClockMs("15:00:60", now), null, "no such second");
same(afterWaitMs(90_000, now), now + 90_000, "a wait");
same(afterWaitMs(0, now), null, "no wait");
same(afterWaitMs(DAY_MS, now), null, "a day is too long");
same(sameDay(now, new Date(2026, 11, 15, 0, 0).getTime()), true, "one calendar day");
same(sameDay(now, new Date(2026, 11, 16, 0, 0).getTime()), false, "under 24 hours on is tomorrow");
