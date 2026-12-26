/** A developer's diagnostic line: per turn, per search point, a time split.
 *  Dev builds only — every `console.info` lands in the user's ruestmeister.log
 *  (`main.tsx`), and a long fight would write thousands of these there.
 *  A line a user's log needs to explain a report (a search ended and why,
 *  a move went another way) stays a plain `console.info`. */
export function devLog(msg: string): void {
  if (import.meta.env.DEV) console.info(msg);
}

/** A dev-only stopwatch for one subject: each call says `what` and the time
 *  since the last call (`[tag] what: N ms`) — where a leg's time goes. */
export function devLap(tag: string): (what: string) => void {
  let at = Date.now();
  return (what) => {
    const now = Date.now();
    devLog(`[${tag}] ${what}: ${now - at} ms`);
    at = now;
  };
}
