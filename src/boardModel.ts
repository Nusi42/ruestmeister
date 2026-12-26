// THE BOARD MODEL — how likely a board is to be won, learned from every
// decided fight the archive holds. It is what the
// BEST step weighs the moves it tries by: each leaves a board, and the one
// that leaves the most winnable board is played.
//
//   logit P(won) = the mode's baseline + Σ weight × feature
//
// A board's features are each side's share of champions standing, HP left,
// turn meter, buffs, debuffs and crowd control per slot, and how much of each
// kit is ready (what a cooldown cut or a Mythical's second body moves), read in Rust
// (`autopilot::board_value`) for the archive and the shadow alike — plus the
// share of the stage's waves already cleared. Every board of a fight learns
// its fight's result; a fight counts once however many boards it has, and as
// Settings › Battle says old fights count.
//
// ONE WEIGHT SET A KIND of battle. The app's one kind is PvE; a module may add
// another (`MoveAdvisor.boardKinds`). PvE learns the waves cleared too: a board early in
// a fresh wave is a full enemy side in a fight that goes well.
//
// The weights are pulled toward the shipped defaults (`boardModelDefaults.json`,
// fitted by `scripts/board-fit.mjs` with this very fit), so an archive of a
// few fights changes little and a long one speaks for itself. A weight set
// by hand stands in for the learned one until it is reset. The baselines
// tell modes apart only for the fit: BEST compares boards of one fight, and
// a baseline moves them all alike.
//
// Pure: no React, no api.

import defaults from "./boardModelDefaults.json";
import gameSurface from "./gameSurface";
import type { TranslateFn } from "./i18n";
import { providers } from "./providers";
import { fitLogistic, weightOf, type LearnFrom, type Row } from "./logistic";
import { isPvpArea, regionAreaType, stagePlaceOf, type StageBook } from "./optimizer/model";
import { AIMS, type Aim } from "./plans";

export const SIDE_KEYS = ["alive", "hp", "tm", "buffs", "debuffs", "cc", "ready"] as const;
export type SideKey = (typeof SIDE_KEYS)[number];
/** One side of a board (`autopilot::board_value::Side`). */
export type Side = Record<SideKey, number>;
/** A board as the model reads it (`autopilot::board_value::Board`); `round`
 *  is the wave it is in, from 1. */
export type Board = { ours: Side; theirs: Side; round: number };

/** One decided fight of the archive (`board_observations`). */
export type BoardObservation = {
  key: string;
  stageId: number;
  startedMs: number;
  victory: boolean;
  boards: Board[];
};

/** A kind of battle with weights of its own, by its name (`BoardKind.key`). */
export type Kind = string;
export const PVE: Kind = "pve";

export type Feature = `${"ours" | "theirs"}.${SideKey}` | "waves";
export const FEATURES: readonly Feature[] = [
  ...(["ours", "theirs"] as const).flatMap((side) => SIDE_KEYS.map((k): Feature => `${side}.${k}`)),
  "waves",
];

export type Weights = Record<Feature, number>;
export const weightsOf = (raw: Partial<Weights>): Weights =>
  Object.fromEntries(FEATURES.map((f) => [f, raw[f] ?? 0])) as Weights;

export type BoardKind = {
  key: Kind;
  /** What it weighs. */
  features: readonly Feature[];
  /** The weights it starts from. */
  defaults: Weights;
  /** Whether a battle on this stage is one of its; the app's own kind takes
   *  every PvE stage. */
  covers: (stageId: number) => boolean;
  /** What Settings call it, and how many battles taught it. */
  label: (t: TranslateFn) => string;
  learned: (t: TranslateFn, count: number) => string;
};
const pveKind: BoardKind = {
  key: PVE,
  features: FEATURES,
  defaults: weightsOf(defaults.pve as Partial<Weights>),
  covers: (stageId) => !isPvpArea(modeOf(stageId)),
  label: (t) => t("settings.boardKind.pve"),
  learned: (t, count) => t("settings.boardLearned.pve", { count }),
};
/** The app's own kind, then a module's. */
export const boardKinds = (): readonly BoardKind[] => [
  pveKind,
  ...providers.moveAdvisor.boardKinds(),
];

/** A weight set by hand is stored under its kind: `pve.ours.hp`. */
export const overrideKey = (kind: Kind, f: Feature) => `${kind}.${f}`;

/** How hard a learned weight is pulled toward its centre (in fights). */
const PULL = 5;
/** How hard a mode's baseline is pulled toward even. */
const MODE_PULL = 1;
const MODE = "mode:";

/** The area a stage belongs to, or one for every unknown stage. */
const modeOf = (stageId: number) => regionAreaType(stagePlaceOf(stageId)?.regionKey) ?? "unknown";
/** The kind a stage's battles are weighed as; the app's own where none covers
 *  them. */
export const kindOf = (stageId: number): Kind =>
  boardKinds().find((k) => k.covers(stageId))?.key ?? PVE;
const TURN_CLOCKS = gameSurface.areas.turnClocks as Record<string, number>;
/** The fixed turn clock of a stage's place, in seconds (SSOT
 *  `areas.turnClocks`: the Abyss Devourer); null where a turn has none. */
export const placeTurnClockS = (stageId: number): number | null =>
  TURN_CLOCKS[modeOf(stageId)] ?? null;

export { AIMS, type Aim };
export const isAim = (x: unknown): x is Aim => AIMS.includes(x as Aim);
const DAMAGE = gameSurface.areas.damageAim as {
  areas: string[];
  regions: string[];
  stageIds: number[];
};
export function aimOf(stageId: number): Aim {
  const region = stagePlaceOf(stageId)?.regionKey ?? null;
  return DAMAGE.areas.includes(modeOf(stageId)) ||
    (region != null && DAMAGE.regions.includes(region)) ||
    DAMAGE.stageIds.includes(stageId)
    ? "damage"
    : "win";
}

/** How many waves a stage fields, off the stage line-ups; 1 when unknown. */
export function stageWaves(book: StageBook | null, stageId: number): number {
  const champions = book?.[String(stageId)]?.champions ?? [];
  return Math.max(1, ...champions.map((c) => c[4] ?? 1));
}

/** The waves cleared, as a share of the stage's `waves`. */
const cleared = (b: Board, waves: number) => (waves > 1 ? (Math.max(1, b.round) - 1) / waves : 0);

export function featuresOf(b: Board, waves = 1): Map<string, number> {
  const f = new Map<string, number>();
  for (const k of SIDE_KEYS) {
    f.set(`ours.${k}`, b.ours[k]);
    f.set(`theirs.${k}`, b.theirs[k]);
  }
  f.set("waves", cleared(b, waves));
  return f;
}

/** One kind's model. */
export type KindModel = {
  /** The weights a board is valued by: the hand-set ones where set, else
   *  the learned ones. */
  w: Weights;
  /** What the fights taught, before any hand-set weight. */
  learned: Weights;
  /** How much each feature varies over the boards learned from — a weight
   *  times this is what it moves a typical board by. */
  spread: Weights;
  /** The features set by hand. */
  overridden: Feature[];
  /** Fights and boards the fit counted (fights weighed by age). */
  fights: number;
  boards: number;
};
export type BoardModel = Record<Kind, KindModel>;

export type FitOpts = {
  /** Weights set by hand, by `overrideKey`, which stand in for the learned ones. */
  overrides?: Record<string, number>;
  /** Where the weights are pulled to; the shipped defaults unless said.
   *  `scripts/board-fit.mjs` fits the defaults themselves. */
  centre?: Partial<Record<Kind, Weights>>;
  /** How many waves a stage fields (`stageWaves`); 1 for every one unsaid. */
  wavesOf?: (stageId: number) => number;
  /** The kinds to fit; every one there is unless said. */
  kinds?: readonly BoardKind[];
};

export function fitBoardModel(
  obs: readonly BoardObservation[],
  h: LearnFrom,
  opts: FitOpts = {},
): BoardModel {
  return Object.fromEntries(
    (opts.kinds ?? boardKinds()).map((k) => [
      k.key,
      fitKind(k, obs, h, opts, opts.centre?.[k.key] ?? k.defaults),
    ]),
  );
}

function fitKind(
  kind: BoardKind,
  obs: readonly BoardObservation[],
  h: LearnFrom,
  opts: FitOpts,
  centre: Weights,
): KindModel {
  const own = new Set(kind.features);
  const rows: Row[] = [];
  let fights = 0;
  for (const o of obs) {
    const wt = weightOf(o.startedMs, h);
    if (wt <= 0 || !o.boards.length || !kind.covers(o.stageId)) continue;
    fights += wt;
    const mode = MODE + modeOf(o.stageId);
    const waves = opts.wavesOf?.(o.stageId) ?? 1;
    for (const b of o.boards) {
      const f = featuresOf(b, waves);
      for (const n of [...f.keys()]) if (!own.has(n as Feature)) f.delete(n);
      f.set(mode, 1);
      rows.push({ f, y: o.victory ? 1 : 0, wt: wt / o.boards.length });
    }
  }
  const { names, w } = fitLogistic(
    rows,
    (n) => (n.startsWith(MODE) ? MODE_PULL : PULL),
    (n) => (n.startsWith(MODE) ? 0 : (centre[n as Feature] ?? 0)),
  );
  const learned = { ...centre };
  names.forEach((n, i) => {
    if (!n.startsWith(MODE)) learned[n as Feature] = w[i]!;
  });
  const spread = spreadOf(rows);
  const overridden = kind.features.filter(
    (f) => opts.overrides?.[overrideKey(kind.key, f)] != null,
  );
  const used = { ...learned };
  for (const f of overridden) used[f] = opts.overrides![overrideKey(kind.key, f)]!;
  return { w: used, learned, spread, overridden, fights, boards: rows.length };
}

/** Each feature's weighted standard deviation over the rows. */
function spreadOf(rows: readonly Row[]): Weights {
  const out = {} as Weights;
  const total = rows.reduce((s, r) => s + r.wt, 0) || 1;
  for (const f of FEATURES) {
    const mean = rows.reduce((s, r) => s + r.wt * (r.f.get(f) ?? 0), 0) / total;
    const v = rows.reduce((s, r) => s + r.wt * ((r.f.get(f) ?? 0) - mean) ** 2, 0) / total;
    out[f] = Math.sqrt(v);
  }
  return out;
}

/** What a board is worth to us: its log-odds of being won, less the mode's
 *  baseline — the same for every board of one fight, so moves compare by
 *  this alone. Higher is better. `waves` is the stage's (`stageWaves`). */
export function boardValue(model: Pick<KindModel, "w">, b: Board, waves = 1): number {
  let z = 0;
  for (const [f, v] of featuresOf(b, waves)) z += model.w[f as Feature] * v;
  return z;
}
