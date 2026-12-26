/**
 * The gear a farm run brought in, for History (`docs/farm-spec.md`,
 * "Runs"): every piece the account gained during the run, at the level it
 * was kept or sold at. A sold piece is gone from the account, so the whole
 * piece is kept here. A run can bring thousands: each is stored as one short
 * row (`pack`), in a family of its own.
 */
import type { SfcPieceVerdict } from "../api";
import { arr, str } from "../decode";
import type { UiAnomLine, UiPiece, UiStatLine } from "../optimizer/model";
import type { FarmLine } from "./model";

export interface GearLogItem {
  /** The piece as last seen: its level is the one it was kept or sold at. */
  piece: UiPiece;
  sold: boolean;
  /** The sellfile rule that decided, where it has a name. */
  rule: string | null;
}

/** The gear of one run, by the run's id. */
export interface GearRunLog {
  run: string;
  items: GearLogItem[];
}

/** The stored gear logs, newest run first. */
export interface FarmGear {
  runs: GearRunLog[];
}

/** Notes every piece not held at the run's start as it is now. A piece seen
 *  again takes its new level. Returns the pieces seen for the first time. */
export function noteSeen(
  log: Map<number, GearLogItem>,
  pieces: readonly UiPiece[],
  before: ReadonlySet<number>,
  verdictOf: (id: number) => SfcPieceVerdict | undefined,
): UiPiece[] {
  const fresh: UiPiece[] = [];
  for (const piece of pieces) {
    const was = log.get(piece.id);
    if (before.has(piece.id) || was?.sold) continue;
    if (!was) fresh.push(piece);
    log.set(piece.id, {
      piece: { ...piece, owner: null },
      sold: false,
      rule: verdictOf(piece.id)?.rule ?? was?.rule ?? null,
    });
  }
  return fresh;
}

export function noteSold(log: Map<number, GearLogItem>, ids: readonly number[]): void {
  for (const id of ids) {
    const was = log.get(id);
    if (was) log.set(id, { ...was, sold: true });
  }
}

/** How many pieces were kept and sold at each level, lowest level first. */
export function byLevel(
  items: readonly GearLogItem[],
): { level: number; kept: number; sold: number }[] {
  const at = new Map<number, { level: number; kept: number; sold: number }>();
  for (const { piece, sold } of items) {
    const row = at.get(piece.level) ?? { level: piece.level, kept: 0, sold: 0 };
    row[sold ? "sold" : "kept"] += 1;
    at.set(piece.level, row);
  }
  return [...at.values()].sort((a, b) => a.level - b.level);
}

/** Every piece a run touched, by what became of it: sold, upgraded and
 *  kept, or kept as it dropped. Upgraded is what a line of What happened
 *  says was (`PieceThen.did`). The Runs tab shows it, playing or ended. */
export function gearOverview(
  items: readonly GearLogItem[],
  lines: readonly FarmLine[],
): { kept: GearLogItem[]; upgraded: GearLogItem[]; sold: GearLogItem[] } {
  const up = new Set(
    lines
      .flatMap((l) => (l.pieces ?? []).filter((p) => p.did?.includes("upgraded")))
      .map((p) => p.id),
  );
  const out = {
    kept: [] as GearLogItem[],
    upgraded: [] as GearLogItem[],
    sold: [] as GearLogItem[],
  };
  for (const i of items) out[i.sold ? "sold" : up.has(i.piece.id) ? "upgraded" : "kept"].push(i);
  return out;
}

// ── Stored rows ───────────────────────────────────────────────────────────

const KINDS: readonly UiStatLine["kind"][] = ["primary", "sub", "ascend"];

/** One piece as a row of plain values; `unpack` reads the same places. */
const pack = ({ piece: p, sold, rule }: GearLogItem): unknown[] => [
  p.id,
  p.slot,
  p.set,
  p.rank,
  p.rarity,
  p.level,
  p.ascendLevel,
  p.requiredFaction,
  // Bits: sold, locked, inbox, reworked.
  +sold | (+p.locked << 1) | (+p.inbox << 2) | (+p.reworked << 3),
  p.mainKey,
  p.lines.map((l) => [KINDS.indexOf(l.kind), l.stat, +l.flat, l.value, l.rolls, l.glyph, l.myth]),
  p.anomalous.map((a) => [a.axis, a.value, a.rolls, a.at]),
  rule,
];

const numbers = (v: unknown, n: number): number[] | null => {
  const x = arr(v);
  return x.length >= n && x.slice(0, n).every((y) => typeof y === "number" && Number.isFinite(y))
    ? (x.slice(0, n) as number[])
    : null;
};

function unpack(v: unknown): GearLogItem | null {
  const head = numbers(v, 9);
  if (!head) return null;
  const x = arr(v);
  const [id, slot, set, rank, rarity, level, ascendLevel, requiredFaction, bits] = head as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const lines = arr(x[10]).flatMap((l): UiStatLine[] => {
    const y = numbers(l, 7);
    const kind = y && KINDS[y[0]!];
    return y && kind
      ? [
          {
            kind,
            stat: y[1]!,
            flat: y[2] === 1,
            value: y[3]!,
            rolls: y[4]!,
            glyph: y[5]!,
            myth: y[6]!,
          },
        ]
      : [];
  });
  const anomalous = arr(x[11]).flatMap((l): UiAnomLine[] => {
    const y = numbers(l, 4);
    return y ? [{ axis: y[0]!, value: y[1]!, rolls: y[2]!, at: y[3]! }] : [];
  });
  return {
    piece: {
      id,
      slot,
      set,
      rank,
      rarity,
      level,
      ascendLevel,
      requiredFaction,
      mainKey: str(x[9]) || null,
      lines,
      anomalous,
      owner: null,
      locked: (bits & 2) !== 0,
      inbox: (bits & 4) !== 0,
      reworked: (bits & 8) !== 0,
    },
    sold: (bits & 1) !== 0,
    rule: str(x[12]) || null,
  };
}

export const encodeFarmGear = (doc: FarmGear): unknown => ({
  runs: doc.runs.map((r) => ({ run: r.run, items: r.items.map(pack) })),
});

/** THE loader of the gear logs: a run without an id and a piece that does
 *  not read whole are dropped; nothing stored is no runs. */
export function decodeFarmGear(raw: unknown): FarmGear {
  const runs = (raw as { runs?: unknown } | null)?.runs;
  return {
    runs: arr(runs).flatMap((v): GearRunLog[] => {
      const x = (v ?? {}) as { run?: unknown; items?: unknown };
      const run = str(x.run);
      return run ? [{ run, items: arr(x.items).flatMap((i) => unpack(i) ?? []) }] : [];
    }),
  };
}
