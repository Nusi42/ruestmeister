// The gear a run brought in: what is noted, and that a stored row reads back.
import type { UiPiece } from "../optimizer/model";
import {
  byLevel,
  decodeFarmGear,
  encodeFarmGear,
  gearOverview,
  noteSeen,
  noteSold,
} from "./gearLog";
import type { GearLogItem } from "./gearLog";

const ok = (c: boolean, what: string) => {
  if (!c) throw new Error(what);
};
const piece = (id: number, level: number): UiPiece => ({
  id,
  slot: 7,
  set: 3,
  rank: 6,
  rarity: 5,
  level,
  ascendLevel: 1,
  locked: true,
  requiredFaction: 2,
  mainKey: "1:flat",
  lines: [
    { kind: "primary", stat: 0, flat: true, value: 265.5, rolls: 0, glyph: 0, myth: 0 },
    { kind: "sub", stat: 4, flat: false, value: 0.06, rolls: 2, glyph: 0.01, myth: 0.02 },
  ],
  anomalous: [{ axis: 3, value: 0.04, rolls: 1, at: 1 }],
  owner: null,
  inbox: false,
  reworked: true,
});

const log = new Map<number, GearLogItem>();
const before = new Set([1]);
const verdict = (id: number) => ({ id, keep: false, matched: true, rule: "Made-up rule" });
const first = noteSeen(
  log,
  [piece(1, 0), piece(2, 0), { ...piece(3, 0), owner: 9 }],
  before,
  () => undefined,
);
ok(first.map((p) => p.id).join() === "2,3", "the new pieces come back");
ok(log.size === 2 && !log.has(1), "older gear is not noted");
ok(log.get(3)!.piece.owner === null, "who wears it is not part of the log");
ok(noteSeen(log, [piece(2, 4), piece(3, 0)], before, verdict).length === 0, "seen once, new once");
ok(log.get(2)!.piece.level === 4, "a piece seen again takes its new level");
noteSold(log, [2, 1]);
noteSeen(log, [piece(2, 0), piece(3, 8)], before, () => undefined);
ok(log.get(2)!.sold && log.get(2)!.piece.level === 4, "a sold piece stays as it was sold");
ok(log.get(3)!.rule === "Made-up rule", "a later read without a sellfile keeps the rule");
ok(
  JSON.stringify(byLevel([...log.values()])) ===
    JSON.stringify([
      { level: 4, kept: 0, sold: 1 },
      { level: 8, kept: 1, sold: 0 },
    ]),
  "counted by level",
);

// Log: 2 sold, 3 kept. A line says 3 was upgraded; 2 was too, but it is sold.
const lineOf = (id: number, did: ("dropped" | "upgraded" | "sold")[]) => ({
  ...piece(id, 8),
  did,
});
const over = gearOverview(
  [...log.values()],
  [
    { atMs: 1, k: "gearBattle", pieces: [lineOf(2, ["dropped", "upgraded", "sold"])] },
    { atMs: 2, k: "gearBattle", pieces: [lineOf(3, ["upgraded"])] },
  ],
);
ok(
  over.kept.length === 0 &&
    over.upgraded.map((i) => i.piece.id).join() === "3" &&
    over.sold.map((i) => i.piece.id).join() === "2",
  "an overview: a sold piece is sold, a kept one the lines upgraded is upgraded",
);
ok(
  gearOverview([...log.values()], [])
    .kept.map((i) => i.piece.id)
    .join() === "3",
  "no line says upgraded: kept",
);

const doc = { runs: [{ run: "r1", items: [...log.values()] }] };
const byKey = (a: [string, unknown], b: [string, unknown]) => a[0].localeCompare(b[0]);
const stored = JSON.parse(JSON.stringify(encodeFarmGear(doc))) as { runs: { items: unknown[] }[] };
ok(
  JSON.stringify(Object.entries(decodeFarmGear(stored).runs[0]!.items[0]!.piece).sort(byKey)) ===
    JSON.stringify(Object.entries(doc.runs[0]!.items[0]!.piece).sort(byKey)),
  "a piece reads back whole",
);
stored.runs[0]!.items.push(["x"], null);
ok(decodeFarmGear(stored).runs[0]!.items.length === 2, "a row that does not read is dropped");
ok(decodeFarmGear(null).runs.length === 0, "nothing stored is no runs");
ok(JSON.stringify(stored.runs[0]!.items[0]).length < 250, "a piece stays a short row");
console.log("gearLog: ok");
