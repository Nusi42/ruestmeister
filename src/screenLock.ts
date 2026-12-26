/** One holder at a time, the others queued in order: the game's screen,
 *  shared by a routine's two lanes (src/routineRun.tsx). */
export function screenLock() {
  let held = false;
  const queue: (() => void)[] = [];
  const acquire = () =>
    held
      ? new Promise<void>((r) => {
          queue.push(r);
        })
      : ((held = true), Promise.resolve());
  const release = () => {
    const next = queue.shift();
    if (next) next();
    else held = false;
  };
  const run = async <T>(fn: () => Promise<T>): Promise<T> => {
    await acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  };
  /** The holder's turn given to the next in line while `fn` runs, then
   *  taken back in its own turn — however `fn` ends. */
  const lend = async <T>(fn: () => Promise<T>): Promise<T> => {
    release();
    try {
      return await fn();
    } finally {
      await acquire();
    }
  };
  return { acquire, release, run, lend };
}
