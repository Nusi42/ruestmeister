/**
 * The stats table's turn meter column: who gave how many turns to the rest
 * of the team.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { HistoryEntry } from "./api";
import { turnMeterGiven } from "./battleStats";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`battleStats: ${what}`);
};

/** A row by `actor` with turn meter deltas: [target id, percent, producer id?]. */
function row(actorId: number, deltas: [number, number, number?][]): HistoryEntry {
  return {
    actorOwnerId: 0,
    actorId,
    deltas: deltas.map(([id, turnMeter, byId]) => ({
      ownerId: id === 9 ? 1 : 0,
      id,
      turnMeter,
      ...(byId != null ? { byOwnerId: 0, byId } : {}),
    })),
  } as unknown as HistoryEntry;
}

const ours = new Set(["0:1", "0:2", "0:3"]);
const tm = turnMeterGiven(
  [
    // A team-wide fill by 1: 30% to each other ally.
    row(1, [
      [2, 30],
      [3, 30],
    ]),
    // A passive of 3's, landing in 2's turn: credited to its producer.
    row(2, [[1, 50, 3]]),
    // A drain on the enemy, and a boost on an enemy: never "given".
    row(1, [[9, -25]]),
    row(1, [[9, 40]]),
  ],
  ours,
);
ok(Math.abs((tm.get("0:1") ?? 0) - 0.6) < 1e-9, `1 gave 0.6 turns (got ${tm.get("0:1")})`);
ok(Math.abs((tm.get("0:3") ?? 0) - 0.5) < 1e-9, "a passive counts for its producer");
ok(!tm.has("0:2"), "the actor of a row is not credited for someone else's boost");
