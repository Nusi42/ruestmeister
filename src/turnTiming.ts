// Where a turn of ours spends its time: one `[turn timing]` log line per turn
// the battle runner (`runTurns` in `battleRunner.ts`) plays, with the React
// render time each `<Profiler onRender={renderTimed}>` adds. Diagnostics
// only — nothing here changes what a turn does. Dev builds only: a release
// build installs no observer and writes no line into the user's log.

import { devLog } from "./devLog";

const ON = import.meta.env.DEV;

/** The webview's main thread held by work of its own (a render, a parse):
 *  every await of a turn waits behind it. Chromium's long tasks (50 ms+),
 *  summed by ONE observer for the app's life; each turn reads and clears. */
const busy = { ms: 0, n: 0 };
if (ON)
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        busy.ms += e.duration;
        busy.n++;
      }
    }).observe({ type: "longtask", buffered: false });
  } catch {
    // No long-task timing here (a test, another engine): the line goes without.
  }

/** WHAT held it: Chromium's long animation frames name each script that
 *  ran in one (who called it — an event, a timer, a promise — and the
 *  function and file), and what the frame spent on style, layout and paint
 *  past them. Summed per script until the turn reads them. */
type FrameScript = {
  duration: number;
  invoker?: string;
  invokerType?: string;
  sourceFunctionName?: string;
  sourceURL?: string;
  sourceCharPosition?: number;
};
type LongFrame = PerformanceEntry & {
  renderStart?: number;
  styleAndLayoutStart?: number;
  scripts?: FrameScript[];
};
const held = { scripts: new Map<string, number>(), renderMs: 0 };
if (ON)
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as LongFrame[]) {
        for (const sc of e.scripts ?? []) {
          const file = (sc.sourceURL ?? "").replace(/^.*\/src\//, "").replace(/\?.*$/, "");
          const at = `${sc.sourceFunctionName || "?"} @${file || "-"}:${sc.sourceCharPosition ?? -1}`;
          const key = `${sc.invokerType ?? "?"} ${sc.invoker ?? ""} → ${at}`;
          held.scripts.set(key, (held.scripts.get(key) ?? 0) + sc.duration);
        }
        // From the start of rendering to the frame's end: style, layout, paint.
        const from = e.renderStart || e.styleAndLayoutStart;
        if (from) held.renderMs += e.startTime + e.duration - from;
      }
    }).observe({ type: "long-animation-frame", buffered: false });
  } catch {
    // No long-animation-frame timing here: the line names no scripts.
  }

/** A single commit slower than this is logged as it happens. */
const SLOW_RENDER_MS = 100;
const renders = new Map<string, { ms: number; n: number }>();
/** Which part of the screen React re-rendered, and for how long: each
 *  `<Profiler id onRender={renderTimed}>` adds its commits' own time here
 *  (dev builds only — a release build reports nothing). The long frames
 *  above named React's scheduler alone. */
export function renderTimed(id: string, _phase: string, actualMs: number): void {
  // One slow commit is said at once, battle or not
  // (the Routine page froze the app ~220 ms every few seconds).
  if (actualMs > SLOW_RENDER_MS) devLog(`[render] ${id}: ${Math.round(actualMs)} ms`);
  const r = renders.get(id) ?? { ms: 0, n: 0 };
  r.ms += actualMs;
  r.n++;
  renders.set(id, r);
}

/** The three scripts that held the thread longest since the last read, and
 *  the render time, as the tail of a `[turn timing]` line; then clears. */
function heldBy(): string {
  const top = [...held.scripts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, ms]) => `${Math.round(ms)} ms ${k}`);
  const render = Math.round(held.renderMs);
  held.scripts.clear();
  held.renderMs = 0;
  const parts = [...renders.entries()]
    .sort((a, b) => b[1].ms - a[1].ms)
    .map(([id, r]) => `${id} ${Math.round(r.ms)} ms/${r.n}`);
  renders.clear();
  return (
    (top.length || render
      ? ` · render ${render} ms · top scripts: ${top.join(" | ") || "none"}`
      : "") + (parts.length ? ` · React: ${parts.join(", ")}` : "")
  );
}

/** Where a turn of ours spends its time, for one `[turn timing]` log line:
 *  the polls from our last cast until the HUD took input again (how many,
 *  the longest gap between two — a gap far past the runner's `POLL_MS` is the webview's
 *  timers held back — and the HUD reads), then each step up to the cast.
 *  A Hydra turn of ours took ~5.8 s against a head's ~1.4 s,
 *  and nothing logged said where the difference went. */
export function turnClock() {
  let castAt = 0;
  let lastPoll = 0;
  let polls = 0;
  let gap = 0;
  let hudMs = 0;
  let lapAt = 0;
  let laps: string[] = [];
  return {
    poll(now: number) {
      if (lastPoll) gap = Math.max(gap, now - lastPoll);
      lastPoll = now;
      polls++;
    },
    hudRead(ms: number) {
      hudMs += ms;
    },
    ready(now: number) {
      laps = castAt
        ? [
            `ready ${now - castAt} ms after our cast (${polls} polls, longest gap ${gap} ms, HUD reads ${hudMs} ms)`,
          ]
        : ["first turn"];
      lapAt = now;
    },
    lap(step: string) {
      const now = Date.now();
      laps.push(`${step} ${now - lapAt}`);
      lapAt = now;
    },
    cast(turn: number) {
      if (!ON) return;
      const hidden = typeof document !== "undefined" && document.hidden;
      const longTasks = busy.n
        ? ` · main thread busy ${Math.round(busy.ms)} ms in ${busy.n} long tasks`
        : "";
      devLog(
        `[turn timing] turn ${turn}: ${laps.join(" · ")} ms${longTasks}${heldBy()}${hidden ? " · app hidden" : ""}`,
      );
      busy.ms = 0;
      busy.n = 0;
      castAt = Date.now();
      // The poll that found this turn is before its steps: a gap from it
      // would count the whole turn as timers held back.
      lastPoll = 0;
      polls = 0;
      gap = 0;
      hudMs = 0;
    },
  };
}
