// A MIN OR MAX RELATIVE TO A TEAM-MATE (F16).
//
// A team member's stat row can say "more than these team-mates" (a Min) or
// "less than these team-mates" (a Max) — a list, or every team-mate — by a
// flat margin or a percent of the team-mate's value as the app shows it. A
// Min stays above each one named, so above the highest; a Max below each,
// so below the lowest. This file is the whole rule: which
// relations stand (a cycle drops the one set last), where the team-mate's
// number comes from, and what bound a run holds a member to. The queue
// (`queue.ts`) asks it before each member's run; the Stats tab and the
// Results band read the same answers. How a team run honours a relation is
// in docs/optimizer-queue.md, "A Min or Max relative to a team-mate".

import { localNumbers } from "../i18n/locale";
import {
  PERCENT_AXES,
  contextSheetBonus,
  currentTotals,
  isAbsentId,
  ownStatFold,
  resolvedContext,
  statReadingFold,
  type AccountData,
  type MateFrom,
  type OptimizerSettings,
  type RelKind,
  type RelationMates,
  type RelationUnit,
  type StatConfig,
  type StatRelation,
  type TeamBound,
  type TeamPlan,
  type UiChampion,
} from "./model";
import type { RosterChamp } from "../api";

/** One relation as a team holds it: `owner`'s `kind` on `axis` names
 *  `mates` — `rel.mates` with `"all"` spelled out as every OTHER member of
 *  the plan, so a member who joins later counts too. */
export type RelEdge = {
  owner: number;
  axis: number;
  kind: RelKind;
  rel: StatRelation;
  mates: number[];
};

/** Whether a relation counts in a run:
 *  - `live`: it does, against `mates` — the ones named who are in the team;
 *  - `gone`: none of its team-mates is in the team (or its owner is not) —
 *    unset until a place is filled, never deleted;
 *  - `cycle`: one of its "above" links closes a loop that can never hold, so
 *    the whole relation is ignored. `loop` walks the loop from the higher
 *    side back to itself, first = last. */
export type RelStatus =
  { k: "live"; mates: number[] } | { k: "gone" } | { k: "cycle"; loop: number[]; mates: number[] };

/** Every relation the members' setups hold, in the plan's order. */
export function teamRelations(
  members: readonly { heroId: number; settings: OptimizerSettings | null }[],
): RelEdge[] {
  const out: RelEdge[] = [];
  for (const m of members) {
    const others = members.map((x) => x.heroId).filter((id) => id !== m.heroId);
    const mates = (rel: StatRelation) =>
      rel.mates === "all" ? others : rel.mates.filter((id) => id !== m.heroId);
    m.settings?.stats.forEach((cfg, axis) => {
      if (cfg.minRel)
        out.push({ owner: m.heroId, axis, kind: "min", rel: cfg.minRel, mates: mates(cfg.minRel) });
      if (cfg.maxRel)
        out.push({ owner: m.heroId, axis, kind: "max", rel: cfg.maxRel, mates: mates(cfg.maxRel) });
    });
  }
  return out;
}

export const relationKey = (owner: number, axis: number, kind: RelKind) =>
  `${owner}:${axis}:${kind}`;

/** The higher side and the lower side of one link of a relation: a Min says
 *  the owner is above the team-mate, a Max says the team-mate is above the
 *  owner. */
function sides(e: RelEdge, mate: number): { high: number; low: number } {
  return e.kind === "min" ? { high: e.owner, low: mate } : { high: mate, low: e.owner };
}

/**
 * THE GRAPH READING: which relations stand. A relation is one link of
 * "above" per team-mate it names that is in the team (`"all"`: one per
 * member); with none, or without its owner, it is `gone`. Relations are
 * taken in the order they were SET (`at`; ties by owner, stat, Min before
 * Max), per stat; one whose link would close a loop of "above" — Arbiter
 * above Lilitu while Lilitu is above Arbiter — can never hold, so the WHOLE
 * relation is ignored. The same team always drops the same relation,
 * whatever order its members run in.
 */
export function relationStatuses(
  edges: readonly RelEdge[],
  present: (heroId: number) => boolean,
): Map<string, RelStatus> {
  const out = new Map<string, RelStatus>();
  const order = [...edges].sort(
    (a, b) =>
      a.rel.at - b.rel.at ||
      a.owner - b.owner ||
      a.axis - b.axis ||
      (a.kind === b.kind ? 0 : a.kind === "min" ? -1 : 1),
  );
  // Per stat: who is above whom, among the relations that stand.
  const above = new Map<number, Map<number, number[]>>();
  for (const e of order) {
    const key = relationKey(e.owner, e.axis, e.kind);
    const mates = e.mates.filter(present);
    if (!present(e.owner) || mates.length === 0) {
      out.set(key, { k: "gone" });
      continue;
    }
    const graph = above.get(e.axis) ?? new Map<number, number[]>();
    above.set(e.axis, graph);
    let loop: number[] | null = null;
    for (const mate of mates) {
      const { high, low } = sides(e, mate);
      const back = pathBetween(graph, low, high);
      if (back) {
        loop = [high, ...back];
        break;
      }
    }
    if (loop) {
      out.set(key, { k: "cycle", loop, mates });
      continue;
    }
    for (const mate of mates) {
      const { high, low } = sides(e, mate);
      graph.set(high, [...(graph.get(high) ?? []), low]);
    }
    out.set(key, { k: "live", mates });
  }
  return out;
}

/** A path `from` → … → `to` along "above" edges, both ends included; null
 *  when there is none. */
function pathBetween(graph: Map<number, number[]>, from: number, to: number): number[] | null {
  const seen = new Set<number>();
  const walk = (at: number): number[] | null => {
    if (at === to) return [at];
    if (seen.has(at)) return null;
    seen.add(at);
    for (const next of graph.get(at) ?? []) {
      const rest = walk(next);
      if (rest) return [at, ...rest];
    }
    return null;
  };
  return walk(from);
}

/** Where a team-mate stands in the run a relation belongs to — decided by
 *  ONE function (`mateState` in `queue.ts`):
 *  - `runs`: searched in this team run. `totals` is their build from it once
 *    their run is done; until then the relation binds whoever runs second;
 *  - `kept`: not searched here, with a kept build (built above, or set aside
 *    after a run): that build;
 *  - `worn`: not searched here and nothing kept: their current gear. */
export type MateState =
  { k: "runs"; totals: number[] | null } | { k: "kept"; totals: number[] } | { k: "worn" };

/** Everything a relation reads about the team, per member. */
export type RelationWorld = {
  stateOf: (heroId: number) => MateState;
  /** Their current gear's totals, the app's own reading (scenario in, buffs
   *  out); null without a stat read. */
  wornOf: (heroId: number) => number[] | null;
  /** Their setup as the run uses it (their picked buffs). */
  settingsOf: (heroId: number) => OptimizerSettings;
};

/** A member's current totals as the Stats tab's Current reads them: her
 *  sheet in the form she is set to, plus what the scenario adds. Without
 *  buffs. */
export function wornReading(
  champ: UiChampion | undefined,
  settings: OptimizerSettings,
  account: Pick<AccountData, "areaBonusLevels"> | null,
): number[] | null {
  if (!champ) return null;
  const sheets = settings.form === 2 ? champ.alt : champ;
  const now = sheets ? currentTotals(sheets) : null;
  if (!now || !sheets) return null;
  const add = contextSheetBonus(resolvedContext(settings, account), sheets.base);
  return now.map((v, axis) => v + (add[axis] ?? 0));
}

/** A member's value of `axis`, read the way a relation compares it: plain,
 *  or with every buff they picked when the relation's row reads with buffs
 *  ("with buffs": both sides after buffs). */
function relationValue(plain: number, axis: number, buffed: boolean, s: OptimizerSettings): number {
  if (!buffed) return plain;
  const f = ownStatFold(s.damage.ownEffects ?? []);
  return plain * (f.mults[axis] ?? 1) + (f.add[axis] ?? 0);
}

/** The inverse: a value read the relation's way, back on the member's own
 *  reading of the stat (their row's "with buffs"). */
function toOwnReading(v: number, axis: number, buffed: boolean, s: OptimizerSettings): number {
  let plain = v;
  if (buffed) {
    const f = ownStatFold(s.damage.ownEffects ?? []);
    const m = f.mults[axis] ?? 1;
    plain = m > 0 ? (v - (f.add[axis] ?? 0)) / m : v;
  }
  const own = statReadingFold(s);
  return plain * (own.mults[axis] ?? 1) + (own.add[axis] ?? 0);
}

/** The bound a relation puts on its OWNER, from the team-mate's value. */
export function ownBound(kind: RelKind, rel: StatRelation, mateValue: number): number {
  const pct = rel.unit === "pct";
  return kind === "min"
    ? pct
      ? mateValue * (1 + rel.by)
      : mateValue + rel.by
    : pct
      ? mateValue * (1 - rel.by)
      : mateValue - rel.by;
}

/** The bound the same relation puts on the TEAM-MATE when the owner's value
 *  is the one known: "Arbiter at least 10 above Lilitu" with Arbiter at 362
 *  is "Lilitu at most 352". Null where no number can hold (a Max of −100%
 *  or more). */
export function mateBound(
  kind: RelKind,
  rel: StatRelation,
  ownerValue: number,
): { kind: RelKind; value: number } | null {
  const pct = rel.unit === "pct";
  if (kind === "min")
    return { kind: "max", value: pct ? ownerValue / (1 + rel.by) : ownerValue - rel.by };
  if (pct && rel.by >= 1) return null;
  return { kind: "min", value: pct ? ownerValue / (1 - rel.by) : ownerValue + rel.by };
}

/** A member's value of `axis` and where it came from — `now` while they
 *  are still to be searched in this run (their current gear, as the
 *  estimate). Plain, without buffs. */
export function mateReading(
  heroId: number,
  axis: number,
  world: RelationWorld,
): { from: MateFrom | "now"; plain: number | null } {
  const st = world.stateOf(heroId);
  if (st.k === "runs" && st.totals) return { from: "run", plain: st.totals[axis] ?? null };
  if (st.k === "kept") return { from: "kept", plain: st.totals[axis] ?? null };
  const worn = world.wornOf(heroId)?.[axis] ?? null;
  return { from: st.k === "runs" ? "now" : "worn", plain: worn };
}

/** Of several team-mates' values, the one a relation answers to: the
 *  highest for a Min (stay above all of them), the lowest for a Max. */
function extreme<T extends { value: number }>(kind: RelKind, of: readonly T[]): T | null {
  let best: T | null = null;
  for (const x of of)
    if (best == null || (kind === "min" ? x.value > best.value : x.value < best.value)) best = x;
  return best;
}

/** Each named team-mate's value of `axis` the relation's way, and where it
 *  came from. `known`: only the ones with a number already decided — not
 *  still to be searched in this run. */
function mateValues(
  e: { owner: number; axis: number },
  mates: readonly number[],
  world: RelationWorld,
  known: boolean,
): { heroId: number; value: number; from: MateFrom | "now" }[] {
  const buffed = world.settingsOf(e.owner).stats[e.axis]?.withBuffs === true;
  return mates.flatMap((heroId) => {
    const read = mateReading(heroId, e.axis, world);
    if (read.plain == null || (known && read.from === "now")) return [];
    const value = relationValue(read.plain, e.axis, buffed, world.settingsOf(heroId));
    return [{ heroId, value, from: read.from }];
  });
}

/**
 * The bounds a run holds `self` to, from every relation that stands and
 * touches them:
 * - their own relations: the team-mates already decided give the bound —
 *   the highest of them plus the margin for a Min, the lowest minus it for
 *   a Max (a percent counts from that one);
 * - their team-mates' relations that name them, the owner's value known:
 *   the other side, per member ("Arbiter at least 10 above each" with
 *   Arbiter at 362 is "this one at most 352").
 * A team-mate still to be searched in this run is left out: when they run,
 * they carry the other side. Whoever runs SECOND is bound.
 */
export function teamBoundsFor(
  self: number,
  edges: readonly RelEdge[],
  statuses: Map<string, RelStatus>,
  world: RelationWorld,
): TeamBound[] {
  const out: TeamBound[] = [];
  for (const e of edges) {
    const st = statuses.get(relationKey(e.owner, e.axis, e.kind));
    if (st?.k !== "live") continue;
    const base = { axis: e.axis, by: e.rel.by, unit: e.rel.unit };
    if (e.owner === self) {
      const known = mateValues(e, st.mates, world, true);
      const top = extreme(e.kind, known);
      // `known` holds no "now"; the test narrows `from` for the bound.
      if (!top || top.from === "now") continue;
      out.push({
        ...base,
        kind: e.kind,
        value: ownBound(e.kind, e.rel, top.value),
        mate: top.heroId,
        mateValue: top.value,
        from: top.from,
        theirs: false,
        ...(known.length > 1 ? { among: known.length } : {}),
      });
    } else if (st.mates.includes(self)) {
      const read = mateReading(e.owner, e.axis, world);
      if (read.from === "now" || read.plain == null) continue;
      const owner = world.settingsOf(e.owner);
      const buffed = owner.stats[e.axis]?.withBuffs === true;
      const ownerValue = relationValue(read.plain, e.axis, buffed, owner);
      const b = mateBound(e.kind, e.rel, ownerValue);
      if (!b) continue;
      out.push({
        ...base,
        kind: b.kind,
        value: toOwnReading(b.value, e.axis, buffed, world.settingsOf(self)),
        mate: e.owner,
        mateValue: ownerValue,
        from: read.from,
        theirs: true,
      });
    }
  }
  return out;
}

/** What a relation field reads right now: whether it counts, the team-mate
 *  that sets the bound (`mate`, the highest for a Min, the lowest for a Max)
 *  and where their number comes from — `now` while any named team-mate is
 *  still to be searched in this run (current gear as the estimate) — that
 *  number the relation's way, the bound it makes, and how many team-mates
 *  the relation compares. Numbers are null where none is known. */
export type FieldReading = {
  status: RelStatus;
  from: MateFrom | "now";
  mate: number | null;
  mateValue: number | null;
  bound: number | null;
  count: number;
};

export function fieldReading(
  owner: number,
  axis: number,
  kind: RelKind,
  rel: StatRelation,
  status: RelStatus,
  world: RelationWorld,
): FieldReading {
  const mates = status.k === "gone" ? [] : status.mates;
  const values = mateValues({ owner, axis }, mates, world, false);
  const top = extreme(kind, values);
  const pending = values.some((v) => v.from === "now");
  return {
    status,
    from: pending ? "now" : (top?.from ?? "worn"),
    mate: top?.heroId ?? null,
    mateValue: top?.value ?? null,
    bound: top == null ? null : ownBound(kind, rel, top.value),
    count: values.length,
  };
}

/** Whether a member is in the team and on this account — a relation naming
 *  anyone else is unset. */
export function memberPresent(
  heroId: number,
  members: readonly { heroId: number }[],
  champions: ReadonlyMap<number, unknown>,
): boolean {
  return !isAbsentId(heroId) && champions.has(heroId) && members.some((m) => m.heroId === heroId);
}

/** The default margin of a fresh relation: +1 of the stat, or one percent
 *  point on a percent stat (strictly ahead on the game's own steps). */
export function defaultMargin(axis: number): number {
  return PERCENT_AXES.has(axis) ? 0.01 : 1;
}

/** A relation's margin as the reader counts it: percent points on a percent
 *  stat, a percent margin as a percent, else the stat's own units. The ONE
 *  way between the stored `by` and the number a field or an agent shows. */
export function marginShown(rel: Pick<StatRelation, "by" | "unit">, axis: number): number {
  return rel.unit === "pct" || PERCENT_AXES.has(axis) ? rel.by * 100 : rel.by;
}

/** The inverse of `marginShown`: a margin as typed, back to the stored `by`
 *  (never below zero). */
export function marginStored(shown: number, unit: RelationUnit, axis: number): number {
  return Math.max(0, unit === "pct" || PERCENT_AXES.has(axis) ? shown / 100 : shown);
}

/**
 * THE FIELD'S TEXT at rest, beside the team-mate's portrait: the margin,
 * signed the way the relation leans ("+1", "+10", "+3%"; a Max "−10"). The
 * one function that writes it, so showing the resolved number there instead
 * stays a one-place change.
 */
export function relationFieldText(
  kind: RelKind,
  rel: Pick<StatRelation, "by" | "unit">,
  axis: number,
): string {
  return `${kind === "min" ? "+" : "−"}${relationMarginText(rel, axis)}`;
}

/** A relation's number as the app shows one — never rounded away: a
 *  percent Min keeps its decimals (241 + 1% = 243.41), up to two. */
export function fmtRelationValue(axis: number, v: number): string {
  return PERCENT_AXES.has(axis) ? `${trim(v * 100)}%` : trim(v);
}

/** Up to two decimals, grouped the reader's way. */
const TWO_PLACES = localNumbers({ maximumFractionDigits: 2 });

function trim(v: number): string {
  return TWO_PLACES.format(v);
}

/** The margin without its sign ("10", "3%") — the other side of a relation
 *  reads it as a distance. */
export function relationMarginText(rel: Pick<StatRelation, "by" | "unit">, axis: number): string {
  const shown = trim(marginShown(rel, axis));
  return rel.unit === "pct" ? `${shown}%` : shown;
}

/** A team-mate's value of `axis` right now, read the way a relation whose
 *  row is `buffed` (or not) compares it, and where it comes from. */
export function mateNow(
  heroId: number,
  axis: number,
  buffed: boolean,
  world: RelationWorld,
): { from: MateFrom | "now"; value: number | null } {
  const read = mateReading(heroId, axis, world);
  return {
    from: read.from,
    value:
      read.plain == null ? null : relationValue(read.plain, axis, buffed, world.settingsOf(heroId)),
  };
}

/** What the Stats tab needs to offer and read relations for the member on
 *  screen — built by the Optimizer page from its team, null when the
 *  champion is optimized alone (the relation is then not offered). */
export type RelationView = {
  owner: number;
  ownerName: string;
  teamName: string;
  /** The other members who can be named, in the plan's order. */
  mates: { heroId: number; name: string; face: RosterChamp | null }[];
  nameOf: (heroId: number) => string;
  faceOf: (heroId: number) => RosterChamp | null;
  status: (axis: number, kind: RelKind) => RelStatus;
  world: RelationWorld;
};

/** A relation naming `mates`, set NOW — the margin of the one it replaces,
 *  else the default. `at` is what a cycle is broken by: the relation set
 *  last is the one ignored (`relationStatuses`). */
export function relationTo(
  mates: RelationMates,
  prev: StatRelation | null,
  axis: number,
): StatRelation {
  return {
    mates,
    by: prev?.by ?? defaultMargin(axis),
    unit: prev?.unit ?? "flat",
    at: Date.now(),
  };
}

/** The team-mates a relation names after `heroId` is ticked or unticked —
 *  `"all"` unticked becomes every OTHER team-mate by hand; null when none
 *  is left (the field is a number again). `others`: the team-mates that
 *  can be named. */
export function toggledMates(
  mates: RelationMates | null,
  heroId: number,
  others: readonly number[],
): RelationMates | null {
  const list = mates === "all" ? [...others] : [...(mates ?? [])];
  const next = list.includes(heroId) ? list.filter((m) => m !== heroId) : [...list, heroId];
  return next.length === 0 ? null : next;
}

/** A stat row's Min (or Max) becomes `rel` — or a number again, null. The
 *  field holds one thing: a relation stands in for the typed number, so
 *  setting one clears it (the menu's "Back to a number" writes it back). */
export function setStatRelation(c: StatConfig, kind: RelKind, rel: StatRelation | null): void {
  if (kind === "min") c.minRel = rel;
  else c.maxRel = rel;
  if (rel) c[kind] = null;
}

/** A stat row's Min (or Max) becomes the NUMBER `value` — every write of a
 *  number goes through here, so one written while a relation stands takes
 *  the field over instead of hiding behind it. */
export function setStatLimit(c: StatConfig, kind: RelKind, value: number | null): void {
  setStatRelation(c, kind, null);
  c[kind] = value;
}

/** Whether a stat row's Min (or Max) holds nothing: no number, no relation. */
export function limitUnset(c: StatConfig, kind: RelKind): boolean {
  return c[kind] == null && (kind === "min" ? c.minRel : c.maxRel) == null;
}

/** `plan` with one member's relation set (or cleared) on her team copy —
 *  `seed` where the team holds no copy of her yet (her own document, the
 *  way the page seeds one). */
export function withMemberStatRelation(
  plan: TeamPlan,
  heroId: number,
  axis: number,
  kind: RelKind,
  rel: StatRelation | null,
  seed: OptimizerSettings,
): TeamPlan {
  return {
    ...plan,
    members: plan.members.map((m) => {
      if (m.heroId !== heroId) return m;
      const settings = structuredClone(m.settings ?? seed);
      const c = settings.stats[axis];
      if (c) setStatRelation(c, kind, rel);
      return { ...m, settings };
    }),
  };
}
