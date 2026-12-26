/**
 * The screen lock a routine's two lanes share (`src/screenLock.ts`): one
 * holder at a time, waiters in the order they asked, and a holder that lends
 * it out gets it back after the borrower's turn.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { screenLock } from "./screenLock";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

const tick = () =>
  new Promise((r) => {
    setTimeout(r, 0);
  });

{
  const lock = screenLock();
  const log: string[] = [];
  // The first lane holds the screen; the second queues two stages.
  await lock.acquire();
  const a = lock.run(async () => {
    log.push("a");
    await tick();
  });
  const b = lock.run(async () => {
    log.push("b");
  });
  await tick();
  ok(log.length === 0, "nothing runs while the screen is held");
  // Lent out: the first queued stage runs, then the holder asks it back.
  lock.release();
  const back = lock.acquire().then(() => log.push("back"));
  await Promise.all([a, b, back]);
  ok(log.join() === "a,b,back", `waiters in order, the holder after them: ${log.join()}`);
  // A failing turn still frees the screen.
  lock.release();
  await lock.run(() => Promise.reject(new Error("x"))).catch(() => null);
  let ran = false;
  await lock.run(async () => {
    ran = true;
  });
  ok(ran, "a turn that threw does not keep the screen");
}

{
  const lock = screenLock();
  const log: string[] = [];
  // The holder lends the screen while it waits: a queued stage runs, and
  // the holder has it back after — even when its wait threw.
  await lock.acquire();
  const other = lock.run(async () => {
    log.push("other");
  });
  await lock
    .lend(async () => {
      await tick();
      log.push("waited");
      throw new Error("x");
    })
    .catch(() => null);
  log.push("back");
  await other;
  ok(log.join() === "other,waited,back", `lent turn runs, holder back after: ${log.join()}`);
  let queued = false;
  const next = lock.run(async () => {
    queued = true;
  });
  await tick();
  ok(!queued, "the lender holds the screen again");
  lock.release();
  await next;
  ok(queued, "released, the next one runs");
}
