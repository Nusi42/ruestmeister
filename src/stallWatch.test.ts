import { STALL_MS, stallWatch } from "./battleRunner";

const ok = (c: boolean, m: string) => {
  if (!c) throw new Error(m);
};
const w = stallWatch(0);
ok(!w.seen("t1", 1), "fresh progress is not a stall");
ok(!w.seen("t1", STALL_MS - 1), "just under the limit");
ok(w.seen("t1", STALL_MS + 1), "no change for the limit stalls");
ok(!w.seen("t2", STALL_MS + 2), "a new turn count is progress");
ok(w.seen("t2", 2 * STALL_MS + 3), "stalls again after a further limit");
w.reset(3 * STALL_MS);
ok(!w.seen("t2", 3 * STALL_MS + 1), "reset (user paused) restarts the wait");
