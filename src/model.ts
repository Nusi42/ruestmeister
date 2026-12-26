// A short unique id for things the user creates.
//
// All that is left of the chores/queue model: the queue runner went with B1
// (the TypeScript runner behind Play is the one
// driver), and its Task / QueueEntry / Trigger / TasksDoc types went with it.
// Not to be confused with `src/optimizer/model.ts`, which is the optimizer's
// own model and very much alive.

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
