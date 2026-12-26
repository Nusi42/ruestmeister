/** Spans of time in ms, defined once: a leaf module, so any file — the
 *  shared components included — can use them without pulling a model in. */
export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** The game day's start: 00:00 UTC — the game's daily update of the arenas,
 *  the crypt, Doom Tower, Cursed City and Grim Forest keys (DailyUpdates
 *  NextUpdateDate, read; the Clan Boss keeps its own hour). */
export const dayStartMs = (nowMs: number) => Math.floor(nowMs / DAY_MS) * DAY_MS;

/** The next `hh:mm` or `hh:mm:ss` from now: today, or tomorrow once today's has passed. */
export function nextClockMs(clock: string, nowMs: number): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(clock);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[3] ?? 0) > 59) return null;
  const at = new Date(nowMs);
  at.setHours(Number(m[1]), Number(m[2]), Number(m[3] ?? 0), 0);
  // The next calendar day, not 24 h on: a clock change between keeps the hour.
  if (at.getTime() <= nowMs) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** `waitMs` from now, for a start after a wait: over nothing and under a day
 *  (what "today or tomorrow" can say), else null. */
export function afterWaitMs(waitMs: number, nowMs: number): number | null {
  return waitMs > 0 && waitMs < DAY_MS ? nowMs + waitMs : null;
}

/** Whether two moments fall on one local calendar day. */
export const sameDay = (a: number, b: number): boolean =>
  new Date(a).toDateString() === new Date(b).toDateString();
