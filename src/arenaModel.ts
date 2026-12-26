// THE ARENA MODEL — how likely a team of ours is to beat a team of theirs,
// learned from every battle the log holds: our attacks AND the battles other
// players started against our defence (learn from
// champions, their combinations and losses, not from saved-team numbers).
//
// ONE logistic model for all three arenas:
// a Tag Team round and a Live Arena battle are four against
// four like a Classic one, so what a champion, a pair, a team or a build is
// worth there is the same knowledge. Only the baseline is per arena. Fitted
// to all of it at once:
//
//   logit P(our side wins) = bias (attack or defence, per arena)
//     + Σ champion strength (ours) − Σ champion strength (theirs)
//     + Σ pair strength (ours)     − Σ pair strength (theirs)
//     + whole-team strength (ours) − whole-team strength (theirs)
//     + this MATCHUP: our four against their four, as met before (a rematch
//       remembers which of our teams beat which of theirs)
//     + saved team (an attack's own team; what an old battle without its
//       champions still teaches)
//     + power weight × log(our power / theirs)   (Classic attacks only)
//     + gear weights × SPD lead, ACC against RES both ways (`GearEdge`),
//       where the battle kept both sides' builds
//     + Σ build terms (ours) − Σ build terms (theirs): each blessing (by its
//       red stars), relic, capstone mastery and completed set, ONE value
//       wherever it is worn, plus a per-champion correction held back like
//       a pair (`Kit`). A build is never forgotten: a
//       champion who swaps back to an old relic brings back what it learned.
//       Every completed set, plain stat sets too: the
//       gear terms read only SPD, ACC and RES, and the replay measured
//       Classic worse with only the sets that carry an effect.
//
// A champion's strength is ONE number for both sides: what makes them hard
// to beat is what makes them good to field. Pairs and whole teams are held
// back harder than singles (a stronger pull to zero), so a combination says
// something only once it has been met often; until then its champions speak
// for it. Fitting everything together is what keeps two champions who always
// appear together from each taking the whole blame for a loss.
//
// Pure: no React, no api.

import {
  buildsWithPicked,
  GEAR_TERMS,
  idsKey,
  isListBattle,
  leftOutBy,
  noFight,
  NOT_SAVED,
  type ArenaBattle,
  type ArenaKind,
  type ArenaLog,
  type LogKind,
  soloBuilds,
  type UnitBuild,
} from "./arenaLog";
import { HOUR_MS } from "./timeUnits";
import gameSurface from "./gameSurface";
import { baseTypeId } from "./heroKind";
import { games, played } from "./recordBook";
import { builtAlike, fightOf, foughtBy, teamKeys, type BuildProfile } from "./arenaStats";
import {
  capstoneMasteriesOf,
  completedSets,
  type UiChampion,
  type UiPiece,
} from "./optimizer/model";
import { fitLogistic, LEARN_ALL, sigmoid, weightOf, type LearnFrom, type Row } from "./logistic";

// How a battle still counts (Settings › Arena) is the learned models' shared
// rule (`src/logistic.ts`).
export { LEARN_ALL, weightOf, type LearnFrom };

/** How one recorded battle teaches the chances now: left out by hand (the
 *  battle, or every battle with its enemy), past "Learn from", without a
 *  result, a Live Arena battle over before it began, or counting `pct`
 *  percent of a fresh battle. */
export type Learned =
  | { k: "outBattle" }
  | { k: "outEnemy" }
  | { k: "old" }
  | { k: "noResult" }
  | { k: "noFight" }
  | { k: "counts"; pct: number };

export function learnedOf(
  b: Pick<ArenaBattle, "id" | "enemyId" | "atMs" | "won" | "rounds" | "fights" | "draft">,
  log: Pick<ArenaLog, "leftOutBattles" | "leftOutEnemies">,
  h: LearnFrom,
): Learned {
  const out = leftOutBy(log, b);
  if (out) return { k: out };
  const wt = weightOf(b.atMs, h);
  if (wt <= 0) return { k: "old" };
  if (b.won == null && b.rounds.every((r) => r == null)) return { k: "noResult" };
  // As `observations` reads Live Arena: a battle never fought teaches nothing.
  if (noFight(b)) return { k: "noFight" };
  return { k: "counts", pct: Math.round(wt * 100) };
}

/** One side of a battle as the model reads it. `members` are grade-free
 *  champion type ids; a saved team whose champions were never recorded
 *  stands as itself (`teamMember`). `teamId` is the team's KEY
 *  (`teamKeys`): its champions, not its preset slot. */
export type Side = { members: number[]; teamId: number | null };

/** A saved team with no recorded champions, as one member of its own. */
export const teamMember = (teamId: number) => -1 - teamId;

/** One battle: our side, theirs, how it went, how much it counts. */
export type Obs = {
  /** Which arena — only the baseline is per arena. */
  kind: LogKind;
  ours: Side;
  theirs: number[];
  won: boolean;
  wt: number;
  /** When it was fought — calibration holds out stretches of time. */
  atMs: number;
  defence: boolean;
  /** log(our power / theirs), clipped; null when either is unknown. */
  power: number | null;
  /** Both sides' gear compared, where the battle kept both builds. */
  gear: GearEdge | null;
  /** Each side's builds; empty where the battle kept none. */
  kits: Kits;
  /** Our champions (grade-free) who fought this battle in other gear than
   *  they wear now (`regearedIn`); empty or absent where nothing says so. */
  changed?: readonly number[];
};

/**
 * ONE CHAMPION'S BUILD as the build terms read it — what a pick weighs
 * beyond who she is: her blessing by its red stars,
 * her relic, her capstone masteries and her completed sets.
 */
export type Kit = {
  /** Grade-free, as the champion terms name her. */
  champ: number;
  blessing: number;
  /** 0–6; a blessing at 0 says nothing (a battle read before the grade was). */
  blessingGrade: number;
  relic: number;
  capstones: number[];
  /** setKindId → completed sets. */
  sets: [number, number][];
};
export type Kits = { ours: readonly Kit[]; theirs: readonly Kit[] };
export const NO_KITS: Kits = { ours: [], theirs: [] };

/** Their builds as the scout knows them, slot by slot against their team
 *  (`buildsInOrder`): a hole is a champion whose build was never kept. */
export type MetBuilds = readonly (UnitBuild | undefined)[];

/** Whether every champion of their team has a kept build. */
const wholeTeam = (theirs: MetBuilds) => theirs.length > 0 && theirs.every((u) => u != null);

/** Both sides' builds for a chance, or none: theirs
 *  must cover their whole team. The model learned builds from
 *  battles that kept both sides; one side alone moves a chance by what the
 *  other side's builds would have taken back — ours always known, theirs
 *  only after a meeting, it ran high. The replay measured it better so, and
 *  again later: ours counted against an AVERAGE enemy build, and
 *  theirs guessed from how their champions are usually built, both scored
 *  Classic worse. A regear moves a chance through the gear terms instead
 *  (`enemyGearTypical`). Coverage counts BUILDS, not kits: a champion with
 *  nothing notable on (`kitOfBuild` null) is known, not missing. */
export function kitsFacing(ours: readonly Kit[], theirs: MetBuilds): Kits {
  return ours.length && wholeTeam(theirs)
    ? { ours, theirs: theirs.flatMap((u) => (u ? (kitOfBuild(u) ?? []) : [])) }
    : NO_KITS;
}

/** Both sides' gear compared, or null: only a whole side compares fairly —
 *  one missing champion could be the fastest. `ourTeam` is how many
 *  champions our side fields. */
export function gearFacing(
  ours: readonly GearStats[],
  ourTeam: number,
  theirs: MetBuilds,
): GearEdge | null {
  const their = theirs.flatMap((u) => (u ? (gearOfBuild(u) ?? []) : []));
  return ours.length === ourTeam && wholeTeam(theirs) && their.length === theirs.length
    ? gearEdge(ours, their)
    : null;
}

/** A battle build's kit; null where the battle kept nothing of it. */
export function kitOfBuild(u: UnitBuild): Kit | null {
  const kit: Kit = {
    champ: baseTypeId(u.typeId),
    blessing: u.blessing,
    blessingGrade: u.blessingGrade,
    relic: u.relic,
    capstones: capstoneMasteriesOf(u.masteries).map((m) => m.id),
    sets: completedSets(Object.entries(u.sets).map(([s, n]): [number, number] => [Number(s), n])),
  };
  const known =
    kit.blessingGrade > 0 || kit.relic > 0 || kit.capstones.length > 0 || kit.sets.length > 0;
  return known ? kit : null;
}

/** One of our champions' kit as she stands now. */
export function kitOfChamp(c: UiChampion, pieceById: ReadonlyMap<number, UiPiece>): Kit {
  const counts = new Map<number, number>();
  for (const id of Object.values(c.equipped)) {
    const set = pieceById.get(id)?.set;
    if (set) counts.set(set, (counts.get(set) ?? 0) + 1);
  }
  return {
    champ: baseTypeId(c.typeId),
    blessing: c.blessingId,
    blessingGrade: c.blessingGrade,
    relic: c.relic?.typeId ?? 0,
    capstones: capstoneMasteriesOf(c.masteryIds ?? []).map((m) => m.id),
    sets: completedSets(counts),
  };
}

/** The top awakening rank; a blessing's term scales by the share of it reached. */
const MAX_AWAKENING: number = gameSurface.staticData.doubleAscend.maxGrade;

/** The build terms one side's kits contribute, with its sign: `k:` shared
 *  by every champion, `K:` this champion's own correction. */
function kitFeatures(kits: readonly Kit[], sign: number, add: (k: string, x: number) => void) {
  for (const kit of kits) {
    const both = (term: string, x: number) => {
      add(`k:${term}`, sign * x);
      add(`K:${kit.champ}|${term}`, sign * x);
    };
    if (kit.blessing > 0 && kit.blessingGrade > 0)
      both(`b${kit.blessing}`, kit.blessingGrade / MAX_AWAKENING);
    if (kit.relic > 0) both(`r${kit.relic}`, 1);
    for (const m of kit.capstones) both(`m${m}`, 1);
    for (const [set, n] of kit.sets) both(`s${set}`, n);
  }
}

/** One champion's stats as the gear terms read them. */
export type GearStats = { speed: number; accuracy: number; resistance: number };

/**
 * BOTH SIDES' GEAR, COMPARED (BACKLOG E-arena-1): what decides most arena
 * battles beyond who fights — who moves first, and whose debuffs land. Each
 * in hundreds of points, clipped to ±1, so a weight reads "per 100 points":
 *
 *   spd    our fastest SPD − their fastest;
 *   accRes our mean ACC − their mean RES (our debuffs land);
 *   resAcc our mean RES − their mean ACC (theirs miss us).
 */
export type GearEdge = { spd: number; accRes: number; resAcc: number };

const GEAR_SCALE = 100;
const clip1 = (x: number) => Math.max(-1, Math.min(1, x));

export function gearEdge(
  ours: readonly GearStats[],
  theirs: readonly GearStats[],
): GearEdge | null {
  if (!ours.length || !theirs.length) return null;
  const max = (xs: readonly GearStats[]) => Math.max(...xs.map((x) => x.speed));
  const mean = (xs: readonly GearStats[], k: keyof GearStats) =>
    xs.reduce((a, x) => a + x[k], 0) / xs.length;
  return {
    spd: clip1((max(ours) - max(theirs)) / GEAR_SCALE),
    accRes: clip1((mean(ours, "accuracy") - mean(theirs, "resistance")) / GEAR_SCALE),
    resAcc: clip1((mean(ours, "resistance") - mean(theirs, "accuracy")) / GEAR_SCALE),
  };
}

/** A build's stats as the gear terms read them; null when one is missing. */
export function gearOfBuild(u: UnitBuild): GearStats | null {
  const { speed, accuracy, resistance } = u.stats;
  return speed != null && accuracy != null && resistance != null
    ? { speed, accuracy, resistance }
    : null;
}

const POWER_CLIP = 1.5;
const clipLog = (ratio: number) => Math.max(-POWER_CLIP, Math.min(POWER_CLIP, Math.log(ratio)));

/** Our side of one battle of a recorded team, as the model learns it and
 *  the replay scores it: the team's champions, else the allies that fought
 *  (a battle played by hand with a team not saved in the game, id 0, has
 *  its champions and no saved team), else the saved team stands as itself. */
export function ourSide(
  team: { champs: readonly number[]; id: number },
  fought: readonly number[] | undefined,
  key?: number | null,
): Side {
  const teamId = key !== undefined ? key : team.id > NOT_SAVED ? team.id : null;
  const members = [...new Set((team.champs.length ? team.champs : (fought ?? [])).map(baseTypeId))];
  return {
    members: members.length ? members : teamId != null ? [teamMember(teamId)] : [],
    teamId,
  };
}

/** One fight's gear and builds, both sides, as the model learns them. */
function fightTerms(builds: readonly UnitBuild[]): Pick<Obs, "gear" | "kits"> {
  const gear = (ally: boolean) =>
    builds.flatMap((u) => (u.ally === ally ? (gearOfBuild(u) ?? []) : []));
  const kits = (ally: boolean) =>
    builds.flatMap((u) => (u.ally === ally ? (kitOfBuild(u) ?? []) : []));
  return {
    gear: gearEdge(gear(true), gear(false)),
    kits: { ours: kits(true), theirs: kits(false) },
  };
}

/** One of our copies as she stands NOW: her SPD and her build. */
export type BuildNow = { speed: number | null; kit: Kit | null };
/** Our copies as they stand now, by roster id; null for one not known. */
export type OursNow = (heroId: number) => BuildNow | null;

/** A SPD change this large is new gear: a piece or
 *  substat swap moves SPD by more, while a battle's own SPD reads within a
 *  point or two of the account's once the leader's aura is out. */
export const REGEAR_SPD = 5;

const setsKey = (sets: readonly (readonly [number, number])[]) =>
  [...sets]
    .map(([s, n]) => `${s}x${n}`)
    .sort()
    .join(",");

/** Whether a copy fought `then` in other gear than she wears `now`: another
 *  relic, blessing or completed sets, or SPD moved by `REGEAR_SPD`. What
 *  either side does not know says nothing. HP, ATK, DEF, ACC and RES are not
 *  compared: a battle's numbers carry arena bonuses the account's lack. */
export function regeared(then: UnitBuild, now: BuildNow): boolean {
  const k = kitOfBuild(then);
  if (k && now.kit) {
    if (k.relic !== now.kit.relic) return true;
    if (k.blessingGrade > 0 && now.kit.blessingGrade > 0) {
      if (k.blessing !== now.kit.blessing || k.blessingGrade !== now.kit.blessingGrade) return true;
    }
    if (k.sets.length && setsKey(k.sets) !== setsKey(now.kit.sets)) return true;
  }
  const s = then.stats.speed;
  return s != null && now.speed != null && Math.abs(s - now.speed) >= REGEAR_SPD;
}

/** Our champions (grade-free) of team `i` of a battle who fought in other
 *  gear than now: each copy the battle names (`heroId`), her build with the
 *  leader's aura out, against `now`. */
export function regearedIn(b: ArenaBattle, i: number, now: OursNow): number[] {
  const fight = fightOf(b, i);
  const ours = buildsWithPicked(b, soloBuilds(fight?.builds ?? [])).filter(
    (u) => u.ally && u.heroId,
  );
  // A Tag Team series with no fights read: `picked` holds all three teams.
  const team = new Set((b.teams[i]?.champs ?? []).map(baseTypeId));
  const changed = new Set<number>();
  for (const u of ours) {
    const c = baseTypeId(u.typeId);
    if (team.size && !team.has(c)) continue;
    const n = now(u.heroId);
    if (n && regeared(u, n)) changed.add(c);
  }
  return [...changed];
}

/** Every battle as the model learns it: our attacks (Tag Team per round),
 *  the battles against our defence, then Live Arena's. Champions left out
 *  of the chances are not met; a battle weighing nothing is dropped. With
 *  `now`, each attack says which of our champions fought in other gear. */
export function observations(log: ArenaLog, h: LearnFrom, now?: OursNow): Obs[] {
  const out = new Set(log.leftOut);
  // Their champions are grade-free already (the board, the log and the
  // defence log all store them so); ours are the account's graded ids.
  const theirsOf = (ids: readonly number[]) => [...new Set(ids)].filter((c) => !out.has(c));
  const obs: Obs[] = [];
  const keyOf = teamKeys(log.battles);
  for (const b of log.battles) {
    if (!isListBattle(b) || leftOutBy(log, b)) continue;
    const wt = weightOf(b.atMs, h);
    if (wt <= 0) continue;
    const classic = b.kind === "classic";
    b.teams.forEach((team, i) => {
      const won = b.rounds[i] ?? b.won;
      if (won == null) return;
      const fight = fightOf(b, i);
      obs.push({
        kind: b.kind,
        ours: ourSide(team, foughtBy(b, i), keyOf(b, i)),
        theirs: theirsOf(b.enemyTeams[classic ? 0 : i] ?? []),
        won,
        wt,
        atMs: b.atMs,
        defence: false,
        power: classic && b.myPower && b.enemyPower > 0 ? clipLog(b.myPower / b.enemyPower) : null,
        ...fightTerms(fight?.builds ?? []),
        ...(now ? { changed: regearedIn(b, i, now) } : null),
      });
    });
  }
  for (const d of log.defences) {
    if (leftOutBy(log, d)) continue;
    const wt = weightOf(d.atMs, h);
    if (wt <= 0) continue;
    d.attackers.forEach((team, i) => {
      const won = d.rounds[i] ?? d.won;
      if (won == null) return;
      const def = d.defence[i] ?? [];
      if (!def.length) return;
      obs.push({
        kind: d.kind,
        ours: ourSide({ champs: def, id: NOT_SAVED }, undefined),
        theirs: theirsOf(team),
        won,
        wt,
        atMs: d.atMs,
        defence: true,
        power: null,
        // The game's log keeps no gear.
        gear: null,
        kits: NO_KITS,
      });
    });
  }
  // Live Arena and Siege: the side that
  // fought on each side, as the record book reads them. A battle over
  // before it began has none.
  for (const g of played(games(log, ["live", "siege"], 0))) {
    if (leftOutBy(log, g.b)) continue;
    const wt = weightOf(g.atMs, h);
    if (wt <= 0) continue;
    obs.push({
      kind: g.b.kind,
      ours: { members: [...new Set(g.ours)], teamId: null },
      theirs: theirsOf(g.theirs),
      won: g.out === "W",
      wt,
      atMs: g.atMs,
      defence: false,
      // Live Arena states no power to compare.
      power: null,
      ...fightTerms(g.fight?.builds ?? []),
    });
  }
  return obs;
}

// ── features ────────────────────────────────────────────────────────────────

/** How hard each kind of term is pulled toward zero (an L2 prior). A
 *  combination needs several battles before it outweighs its champions. */
// The power weight is held as firmly as a champion: when most battles share
// one ratio it is nearly the bias, and a weak pull let it take any sign.
// A build term is held a HUNDRED times harder than a champion:
// hundreds of blessing, relic, mastery and set terms beside a
// few hundred battles learned noise, and the replay (`npm run arena:replay`)
// measured Classic chances far worse with them than without. Held this hard
// they still speak once a build has been worn in very many battles; its
// per-champion correction is held three times harder again.
const PULL = {
  single: 1,
  pair: 3,
  team: 6,
  savedTeam: 3,
  bias: 0.05,
  power: 1,
  gear: 1,
  build: 100,
  buildChamp: 300,
  // Held as firmly as a whole team: one battle is luck; the same result two
  // or three times says something about these two fours.
  matchup: 6,
  ownCopy: 2,
};

const pairKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function pairsOf(ids: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) out.push([ids[i]!, ids[j]!]);
  return out;
}

/** The feature names one side contributes, with its sign. */
function sideFeatures(
  members: readonly number[],
  sign: number,
  add: (k: string, x: number) => void,
) {
  for (const c of members) add(`s:${c}`, sign);
  for (const [a, b] of pairsOf(members)) add(`p:${pairKey(a, b)}`, sign);
  if (members.length >= 2) add(`t:${idsKey(members)}`, sign);
}

/**
 * OUR SIDE's features: its champions, pairs and team as `sideFeatures` names
 * them, plus each champion's OUR COPY term. `s:` is
 * shared by both sides, so it is learned mostly from meeting her — a
 * champion hard to beat as an enemy rated our bare copy just as high. `o:`
 * is learned only from battles we fielded her in: how our copy does beyond
 * what the champion does.
 */
function ourFeatures(
  members: readonly number[],
  add: (k: string, x: number) => void,
  changed: readonly number[] = [],
) {
  sideFeatures(members, 1, add);
  for (const c of members) if (c >= 0 && !changed.includes(c)) add(`o:${c}`, 1);
}

const pullOf = (k: string) =>
  k.startsWith("s")
    ? PULL.single
    : k.startsWith("p")
      ? PULL.pair
      : k.startsWith("t")
        ? PULL.team
        : k.startsWith("T")
          ? PULL.savedTeam
          : k === "power"
            ? PULL.power
            : k.startsWith("g")
              ? PULL.gear
              : k.startsWith("k")
                ? PULL.build
                : k.startsWith("K")
                  ? PULL.buildChamp
                  : k.startsWith("m")
                    ? PULL.matchup
                    : k.startsWith("o")
                      ? PULL.ownCopy
                      : PULL.bias;

/** Our four against their four — the term a rematch remembers. Real
 *  champions only (a saved team standing in is no four), two or more aside. */
function matchupKey(ours: readonly number[], theirs: readonly number[]): string | null {
  if (ours.length < 2 || theirs.length < 2 || ours.some((c) => c < 0)) return null;
  return `m:${idsKey(ours)}|${idsKey(theirs)}`;
}

const biasKey = (kind: LogKind, defence: boolean) =>
  `bias:${defence ? "defence" : "attack"}:${kind}`;

function featuresOf(o: {
  kind: LogKind;
  ours: Side;
  theirs: readonly number[];
  defence: boolean;
  power: number | null;
  gear: GearEdge | null;
  kits: Kits;
  changed?: readonly number[];
}): Map<string, number> {
  const f = new Map<string, number>();
  const add = (k: string, x: number) => f.set(k, (f.get(k) ?? 0) + x);
  add(biasKey(o.kind, o.defence), 1);
  // A battle fought in other gear than now still teaches who the champions
  // are and how they pair, but not how THIS team or THIS matchup does as it
  // stands now, nor how our copy does.
  const changed = o.changed ?? [];
  ourFeatures(o.ours.members, add, changed);
  sideFeatures(o.theirs, -1, add);
  const mk = changed.length ? null : matchupKey(o.ours.members, o.theirs);
  if (mk) add(mk, 1);
  if (o.ours.teamId != null && !o.defence && !changed.length) add(`T:${o.ours.teamId}`, 1);
  if (o.power != null) add("power", o.power);
  if (o.gear) for (const g of GEAR_TERMS) add(`g:${g}`, o.gear[g]);
  kitFeatures(o.kits.ours, 1, add);
  kitFeatures(o.kits.theirs, -1, add);
  return f;
}

// ── the fit ─────────────────────────────────────────────────────────────────

export type Model = {
  /** The arena this model answers for: its baseline. Everything else is
   *  learned from all three arenas. */
  kind: ArenaKind;
  /** Learned weight per feature name; absent = 0 (never met). */
  w: ReadonlyMap<string, number>;
  /** Weighted battles behind each feature — how much a term rests on. */
  seen: ReadonlyMap<string, number>;
  /** Weighted battles per saved team, and per (saved team, enemy champion). */
  teamBattles: ReadonlyMap<number, number>;
  teamMet: ReadonlyMap<string, number>;
  /** Weighted battles anyone fought against each enemy champion. */
  champMet: ReadonlyMap<number, number>;
  /** Weighted battles each three champions fought on one side together —
   *  the model has no term of its own for three, so this is counted apart. */
  threeSeen: ReadonlyMap<string, number>;
  /** Weighted battles behind the whole fit. */
  total: number;
  /** Per arena, how the fit's log-odds become a chance that holds
   *  (`calibrate`). */
  cal: Readonly<Record<LogKind, Cal>>;
};

/** A chance's log-odds `x` as it holds: `b + a·x`. */
export type Cal = { a: number; b: number };
const SAME: Cal = { a: 1, b: 0 };

/** Fits the model and its calibration. */
export function fit(obs: readonly Obs[]): Omit<Model, "kind"> {
  // Each battle's features read once: the fit and its five calibration
  // folds all learn from them.
  const feats = obs.map(featuresOf);
  return { ...fitTerms(obs, feats), cal: calibrate(obs, feats) };
}

/**
 * CALIBRATION: the fit's chances ran high — the
 * picked battles were won well below what was shown, and a high chance is
 * what lets the lift (`exploreLift`) spend itself. So each battle of our
 * attacks is scored by a fit that never saw it — the log cut into `FOLDS`
 * stretches of time, each held out in turn, the way the next battles are
 * unseen (the replay measured that better than folds that interleave) —
 * and per arena two numbers are fitted that turn those log-odds into
 * chances that held: `a` stretches or shrinks them, `b` moves them. Both are pulled toward "as fitted" (`CAL_PULL`), so a short log
 * changes little; an arena with fewer than `CAL_MIN` battles keeps the fit
 * as it is.
 */
const FOLDS = 5;
const CAL_MIN = 30;
const CAL_PULL = 2;
export function calibrate(
  obs: readonly Obs[],
  feats: readonly Map<string, number>[] = obs.map(featuresOf),
): Record<LogKind, Cal> {
  const held: { kind: LogKind; z: number; y: number; wt: number }[] = [];
  // Each battle's stretch: its place in time, cut into FOLDS even parts.
  const fold = new Int32Array(obs.length);
  obs
    .map((o, i) => [o.atMs, i] as const)
    .sort((a, b) => a[0] - b[0])
    .forEach(([, i], r) => (fold[i] = Math.floor((r * FOLDS) / obs.length)));
  for (let f = 0; f < FOLDS; f++) {
    const test = obs.flatMap((o, i) => (fold[i] === f && !o.defence ? [i] : []));
    if (!test.length) continue;
    // Only the weights: a fold's counts (`fitTerms`) are never read.
    const w = weightsOf(
      obs.flatMap((o, i) => (fold[i] !== f ? [{ f: feats[i]!, y: rowY(o), wt: o.wt }] : [])),
    );
    for (const i of test) {
      const o = obs[i]!;
      let z = 0;
      for (const [k, x] of feats[i]!) z += (w.get(k) ?? 0) * x;
      held.push({ kind: o.kind, z, y: rowY(o), wt: o.wt });
    }
  }
  const of = (kind: LogKind): Cal => {
    const rows = held.filter((r) => r.kind === kind);
    if (rows.reduce((s, r) => s + r.wt, 0) < CAL_MIN) return SAME;
    // Newton's method on the weighted log-loss of sigmoid(b + a·z), plus the pull.
    let a = 1;
    let b = 0;
    for (let it = 0; it < 50; it++) {
      let ga = CAL_PULL * (a - 1);
      let gb = CAL_PULL * b;
      let haa = CAL_PULL;
      let hab = 0;
      let hbb = CAL_PULL;
      for (const r of rows) {
        const p = sigmoid(b + a * r.z);
        const e = r.wt * (p - r.y);
        const v = r.wt * p * (1 - p);
        ga += e * r.z;
        gb += e;
        haa += v * r.z * r.z;
        hab += v * r.z;
        hbb += v;
      }
      const det = haa * hbb - hab * hab;
      if (!(det > 1e-12)) break;
      const da = (hbb * ga - hab * gb) / det;
      const db = (haa * gb - hab * ga) / det;
      a -= da;
      b -= db;
      if (Math.abs(da) + Math.abs(db) < 1e-9) break;
    }
    // A chance never runs against the fit: what made it rise still does.
    return a > 0 && Number.isFinite(a + b) ? { a, b } : SAME;
  };
  return {
    classic: of("classic"),
    tagTeam: of("tagTeam"),
    live: of("live"),
    siege: of("siege"),
  };
}

/** Fits the terms: weighted logistic loss plus each term's pull
 *  (`fitLogistic`). */
const rowY = (o: Obs): 0 | 1 => (o.won ? 1 : 0);

/** The fitted weight per feature name, and nothing else. */
function weightsOf(rows: readonly Row[]): Map<string, number> {
  const { names, w } = fitLogistic(rows, pullOf);
  return new Map(names.map((k, i) => [k, w[i]!]));
}

function fitTerms(
  obs: readonly Obs[],
  feats: readonly Map<string, number>[],
): Omit<Model, "kind" | "cal"> {
  const weights = weightsOf(feats.map((f, r) => ({ f, y: rowY(obs[r]!), wt: obs[r]!.wt })));
  const seen = new Map<string, number>();
  const teamBattles = new Map<number, number>();
  const teamMet = new Map<string, number>();
  const champMet = new Map<number, number>();
  const threeSeen = new Map<string, number>();
  let total = 0;
  obs.forEach((o, r) => {
    total += o.wt;
    // Each battle's features were read once, for the fit.
    for (const k of feats[r]!.keys()) seen.set(k, (seen.get(k) ?? 0) + o.wt);
    for (const c of o.theirs) champMet.set(c, (champMet.get(c) ?? 0) + o.wt);
    for (const side of [o.ours.members, o.theirs])
      for (const t of threesOf(side))
        threeSeen.set(idsKey(t), (threeSeen.get(idsKey(t)) ?? 0) + o.wt);
    const tid = o.ours.teamId;
    if (tid == null || o.defence) return;
    teamBattles.set(tid, (teamBattles.get(tid) ?? 0) + o.wt);
    for (const c of o.theirs) teamMet.set(`${tid}|${c}`, (teamMet.get(`${tid}|${c}`) ?? 0) + o.wt);
  });
  return {
    w: weights,
    seen,
    teamBattles,
    teamMet,
    champMet,
    threeSeen,
    total,
  };
}

/** The model for one arena of a log: ONE fit over all three arenas per log and
 *  hour — a board read and every pick on it ask for the same one — answering
 *  with `kind`'s baseline. */
const CACHE = new WeakMap<ArenaLog, Map<string, Omit<Model, "kind">>>();
export function modelOf(log: ArenaLog, kind: ArenaKind, h: LearnFrom, now?: OursNow): Model {
  const hour = Math.floor(h.nowMs / HOUR_MS);
  const key = `${h.fadeDays}|${h.fromDays}|${h.metaMs ?? ""}|${h.metaShare ?? ""}|${hour}|${now ? nowKey(log, now) : ""}`;
  const byKey = CACHE.get(log) ?? new Map<string, Omit<Model, "kind">>();
  CACHE.set(log, byKey);
  let m = byKey.get(key);
  if (!m) {
    m = fit(observations(log, { ...h, nowMs: hour * HOUR_MS }, now));
    byKey.set(key, m);
  }
  return { ...m, kind };
}

/** What of `now` the model reads for this log: the build of every copy its
 *  battles name. A regear of any of them refits; anything else does not. */
function nowKey(log: ArenaLog, now: OursNow): string {
  const ids = new Set<number>();
  for (const b of log.battles)
    for (const u of [...b.picked, ...b.fights.flatMap((f) => f.builds)])
      if (u.ally && u.heroId) ids.add(u.heroId);
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => {
      const n = now(id);
      return n
        ? `${id}:${n.speed ?? ""}:${n.kit ? `${n.kit.relic}.${n.kit.blessing}.${n.kit.blessingGrade}.${setsKey(n.kit.sets)}` : ""}`
        : "";
    })
    .join(";");
}

// ── a chance, with its why ──────────────────────────────────────────────────

export type ChancePart =
  /** Our team against an even enemy: its champions, their pairs, the team. */
  | { k: "usual"; p: number; n: number }
  /** Their whole team, as met before. */
  | { k: "team"; n: number; points: number }
  /** Two of their champions together, beyond what each does alone. */
  | { k: "pair"; a: number; b: number; n: number; points: number }
  /** This exact matchup — our four against their four — as met before. */
  | { k: "matchup"; n: number; points: number }
  /** One enemy champion: `n` battles of this team against them, `nAll` of
   *  every battle the log holds. */
  | { k: "champ"; typeId: number; n: number; nAll: number; points: number }
  | { k: "power"; ratio: number; points: number }
  /** A gear comparison: `diff` in stat points (ours − theirs). */
  | { k: "gear"; term: (typeof GEAR_TERMS)[number]; diff: number; points: number }
  /** One side's blessings, relics, masteries and sets, all together. */
  | { k: "builds"; ours: boolean; points: number };

export type Chance = {
  /** 0..1 */
  p: number;
  /** Battles of this team the chance rests on. */
  n: number;
  /** ± in percentage points, from n. */
  plusMinus: number;
  parts: ChancePart[];
};

/** The model's terms as a chance reads them: each through its arena's
 *  calibration (`calibrate`), which also moves the baseline by `b`. */
function termsOf(m: Model): { w: (k: string) => number; base: number } {
  const { a, b } = m.cal[m.kind];
  return { w: (k) => a * (m.w.get(k) ?? 0), base: b };
}

/** A pair or team term worth a line of its own, in log-odds. */
const SHOWN = 0.05;

/** One team of ours against one enemy team. Their power and ours may be
 *  unknown; a champion never met adds nothing. */
export function chanceOf(
  m: Model,
  ours: Side,
  theirs: readonly number[],
  ourPower: number | null,
  theirPower: number | null,
  /** Both sides' gear compared (`gearEdge`), where both are known. */
  gear: GearEdge | null = null,
  /** Each side's builds, where known. */
  kits: Kits = NO_KITS,
): Chance {
  const { w, base } = termsOf(m);
  const enemy = [...new Set(theirs)];
  let x = base + w(biasKey(m.kind, false));
  ourFeatures(ours.members, (k, s) => (x += s * w(k)));
  if (ours.teamId != null) x += w(`T:${ours.teamId}`);
  const n = ours.teamId != null ? (m.teamBattles.get(ours.teamId) ?? 0) : 0;
  const parts: ChancePart[] = [{ k: "usual", p: sigmoid(x), n: Math.round(n) }];
  const step = (d: number) => {
    const before = sigmoid(x);
    x += d;
    return (sigmoid(x) - before) * 100;
  };
  // A term too small for a line of its own still counts toward the chance:
  // it is in the fit, and `chanceAgainst` adds it too.
  const shown = (d: number, part: (points: number) => ChancePart) => {
    if (Math.abs(d) >= SHOWN) parts.push(part(step(d)));
    else x += d;
  };
  // A REMATCH first: our four against these four, as met before.
  const mk = matchupKey(ours.members, enemy);
  if (mk) {
    shown(w(mk), (points) => ({ k: "matchup", n: Math.round(m.seen.get(mk) ?? 0), points }));
  }
  if (enemy.length >= 2) {
    const tk = `t:${idsKey(enemy)}`;
    shown(-w(tk), (points) => ({ k: "team", n: Math.round(m.seen.get(tk) ?? 0), points }));
  }
  for (const [a, b] of pairsOf(enemy)) {
    const pk = `p:${pairKey(a, b)}`;
    shown(-w(pk), (points) => ({ k: "pair", a, b, n: Math.round(m.seen.get(pk) ?? 0), points }));
  }
  for (const c of enemy) {
    if (!m.seen.has(`s:${c}`)) continue;
    const met = ours.teamId != null ? (m.teamMet.get(`${ours.teamId}|${c}`) ?? 0) : 0;
    parts.push({
      k: "champ",
      typeId: c,
      n: Math.round(met),
      nAll: Math.round(m.champMet.get(c) ?? 0),
      points: step(-w(`s:${c}`)),
    });
  }
  if (ourPower && theirPower && theirPower > 0) {
    const ratio = ourPower / theirPower;
    parts.push({ k: "power", ratio, points: step(w("power") * clipLog(ratio)) });
  }
  if (gear)
    for (const g of GEAR_TERMS)
      shown(w(`g:${g}`) * gear[g], (points) => ({
        k: "gear",
        term: g,
        diff: gear[g] * GEAR_SCALE,
        points,
      }));
  for (const [mine, side] of [
    [true, kits.ours],
    [false, kits.theirs],
  ] as const) {
    let d = 0;
    kitFeatures(side, mine ? 1 : -1, (k, v) => (d += v * w(k)));
    shown(d, (points) => ({ k: "builds", ours: mine, points }));
  }
  const p = sigmoid(x);
  return {
    p,
    n: Math.round(n),
    plusMinus: n ? Math.round(100 * Math.sqrt((p * (1 - p)) / n)) : 50,
    parts,
  };
}

// ── what the model has learned, for people ──────────────────────────────────

function threesOf(ids: readonly number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++)
      for (let k = j + 1; k < ids.length; k++) out.push([ids[i]!, ids[j]!, ids[k]!]);
  return out;
}

/** Champions and how much better they do together than apart, in points
 *  against an even battle, over how many battles they fought side by side. */
export type GroupStrength = { members: number[]; points: number; n: number };

/**
 * The champions alone (`size` 1) or the groups of 2, 3 or 4 the model has
 * learned most about, strongest first — real champions only (never a saved
 * team standing in), met at least `minSeen` times. One champion is their own
 * strength; a group is everything beyond what each does alone: a pair its
 * pair term; three their three pair terms; four their six pair terms and
 * their whole-team term. Each term reads as a chance reads it (`termsOf`),
 * scaled by the arena's calibration; its baseline does not count, as a
 * group is measured from an even battle.
 */
export function strongGroups(
  m: Model,
  size: 1 | 2 | 3 | 4,
  minSeen: number,
  take: number,
): GroupStrength[] {
  const { w } = termsOf(m);
  const together = (ids: readonly number[]) =>
    (ids.length === 1 ? w(`s:${ids[0]}`) : 0) +
    pairsOf(ids).reduce((x, [a, b]) => x + w(`p:${pairKey(a, b)}`), 0) +
    (ids.length === 4 ? w(`t:${idsKey(ids)}`) : 0);
  const groups: [number[], number][] =
    size === 1
      ? [...m.seen].flatMap(([k, n]): [number[], number][] =>
          k.startsWith("s:") ? [[[Number(k.slice(2))], n]] : [],
        )
      : size === 2
        ? [...m.seen].flatMap(([k, n]): [number[], number][] =>
            k.startsWith("p:") ? [[k.slice(2).split("|").map(Number), n]] : [],
          )
        : size === 3
          ? [...m.threeSeen].map(([k, n]): [number[], number] => [k.split(",").map(Number), n])
          : [...m.seen].flatMap(([k, n]): [number[], number][] => {
              if (!k.startsWith("t:")) return [];
              const ids = k.slice(2).split(",").map(Number);
              return ids.length === 4 ? [[ids, n]] : [];
            });
  return groups
    .filter(([ids, n]) => n >= minSeen && ids.every((c) => c >= 0))
    .map(([members, n]) => ({
      members,
      points: (sigmoid(together(members)) - 0.5) * 100,
      n: Math.round(n),
    }))
    .sort((x, y) => y.points - x.points)
    .slice(0, take);
}

// ── teams to build ──────────────────────────────────────────────────────────

/**
 * A GROUP'S OWN RECORD: "put these together and you
 * win x%", read from how those very champions did together — never a sum of
 * what each does alone. Each group of our champions (one to four of them)
 * has its record from our attacks in EVERY arena
 * (a team that works works in any; each Tag Team series is
 * three teams to learn from), each battle counted as Settings › Arena
 * counts it. Its chance is that record, filled out toward its sub-groups: a four leans on
 * its threes until it has battles of its own, a three on its pairs, a pair
 * on its champions, a champion on our record in the arena asked about.
 * Replayed, pooling read Classic far better and Tag Team the same. `TOGETHER_PULL` battles of its own weigh as much as
 * all of that. Replayed over past battles this scored as well as the
 * model's own side alone, and barely moved from 1 to 12; most of what
 * decides a battle is still who the enemy is, which this chance leaves out.
 */
const TOGETHER_PULL = 8;

/** One group of our champions: the plain counts a person reads, and the
 *  chance its record gives. */
export type GroupRecord = {
  members: number[];
  won: number;
  battles: number;
  p: number;
};

/** Every group of one to all of `ids`, the whole last. */
function groupsOf(ids: readonly number[]): number[][] {
  const out: number[][] = [];
  for (let mask = 1; mask < 1 << ids.length; mask++)
    out.push(ids.filter((_, i) => mask & (1 << i)));
  return out;
}

/** Every group of our champions' record, and the fours among them. */
export type GroupBook = {
  of: (members: readonly number[]) => GroupRecord;
  /** Every four (or more) that fought on our side, as a `GroupRecord`. */
  fours: GroupRecord[];
};

/** The record of every group of our champions in our attacks, read as
 *  `GroupRecord`s, starting from our record in `kind`. Real champions only: a saved team standing in for
 *  champions the log never kept is no group. */
export function groupRecords(obs: readonly Obs[], kind: ArenaKind): GroupBook {
  const rec = new Map<string, { wWon: number; wt: number; won: number; battles: number }>();
  const teams = new Set<string>();
  let wWon = 0;
  let wt = 0;
  for (const o of obs) {
    const ids = o.ours.members;
    if (o.defence || !ids.length || ids.some((c) => c < 0)) continue;
    if (ids.length >= ARENA_TEAM_SIZE) teams.add(idsKey(ids));
    if (o.kind === kind) {
      wt += o.wt;
      if (o.won) wWon += o.wt;
    }
    for (const g of groupsOf(ids)) {
      const k = idsKey(g);
      const r = rec.get(k) ?? { wWon: 0, wt: 0, won: 0, battles: 0 };
      r.wt += o.wt;
      r.battles += 1;
      if (o.won) {
        r.wWon += o.wt;
        r.won += 1;
      }
      rec.set(k, r);
    }
  }
  // Our record in this arena, one win and one loss added so an empty log
  // reads as even.
  const base = (wWon + 1) / (wt + 2);
  const memo = new Map<string, GroupRecord>();
  const of = (members: readonly number[]): GroupRecord => {
    const ids = [...new Set(members)].sort((a, b) => a - b);
    const k = ids.join(",");
    const hit = memo.get(k);
    if (hit) return hit;
    const prior =
      ids.length <= 1
        ? base
        : ids.reduce((sum, _, i) => sum + of(ids.filter((_, j) => j !== i)).p, 0) / ids.length;
    const r = rec.get(k);
    const out: GroupRecord = {
      members: ids,
      won: r?.won ?? 0,
      battles: r?.battles ?? 0,
      p: ((r?.wWon ?? 0) + TOGETHER_PULL * prior) / ((r?.wt ?? 0) + TOGETHER_PULL),
    };
    memo.set(k, out);
    return out;
  };
  return { of, fours: [...teams].map((k) => of(k.split(",").map(Number))) };
}

/** A team the list would field: its own record and chance, every smaller
 *  group of it that chance leans on, and — for a fielded four with one
 *  champion changed — who went out and who came in. */
export type Recommended = GroupRecord & {
  /** Its threes, pairs and champions, the larger first. */
  groups: GroupRecord[];
  swap: { out: number; in: number } | null;
};

/** A four is fielded once it fought together in this many battles. */
export const MIN_TOGETHER = 3;
/** How alike two champions' builds must be for one to stand in for the
 *  other (`builtAlike`, 1 = the same kind of build). */
const ALIKE = 0.8;
/** How many teams to build each arena lists: a
 *  Tag Team series needs three that share no champion, so it gets more to
 *  choose them from. */
export const TEAMS_TO_BUILD: Record<ArenaKind, number> = {
  classic: 10,
  tagTeam: 15,
};

/** Champions in one arena team, every arena alike (SSOT `arena.teamSize`). */
const ARENA_TEAM_SIZE = gameSurface.arena.teamSize;

/**
 * THE TEAMS TO BUILD (only teams that make sense):
 * every four we fielded together (`MIN_TOGETHER`), and each of them with
 * ONE champion swapped for one of ours built the same way (`alike`, from
 * the builds the log kept — a speed lead for a speed lead, a nuker for a
 * nuker). Nothing else: four champions who never shared a side are no
 * team, and a swap that changes what the team is built from is no longer
 * the team that fought. By chance (`groupRecords`), the best `count`
 * first. A swap that shares three champions with a team already listed is
 * skipped, so a swap shows only where it beats the four it changes; a
 * fielded four is always listed. Deterministic: the same log answers the
 * same list.
 */
export function recommendTeams(
  book: GroupBook,
  owned: readonly number[],
  alike: (out: number, inn: number) => number,
  count: number,
): Recommended[] {
  const fours = book.fours.filter((f) => f.battles >= MIN_TOGETHER);
  const swaps = new Map<string, { out: number; in: number; how: number }>();
  for (const f of fours)
    for (const out of f.members)
      for (const inn of owned) {
        if (f.members.includes(inn)) continue;
        const how = alike(out, inn);
        if (how < ALIKE) continue;
        const k = idsKey([...f.members.filter((c) => c !== out), inn]);
        if ((swaps.get(k)?.how ?? -1) < how) swaps.set(k, { out, in: inn, how });
      }
  const fielded = new Set(fours.map((f) => idsKey(f.members)));
  const all = [
    ...fours,
    ...[...swaps.keys()]
      .filter((k) => !fielded.has(k))
      .map((k) => book.of(k.split(",").map(Number))),
  ].sort((x, y) => y.p - x.p || idsKey(x.members).localeCompare(idsKey(y.members)));
  const picked: GroupRecord[] = [];
  for (const r of all) {
    if (picked.length >= count) break;
    const own = fielded.has(idsKey(r.members));
    const near = picked.some((o) => o.members.filter((c) => r.members.includes(c)).length >= 3);
    if (own || !near) picked.push(r);
  }
  return picked.map((r) => {
    const s = fielded.has(idsKey(r.members)) ? null : swaps.get(idsKey(r.members));
    return {
      ...r,
      groups: groupsOf(r.members)
        .filter((g) => g.length < r.members.length)
        .map(book.of)
        .sort((x, y) => y.members.length - x.members.length || y.p - x.p),
      swap: s ? { out: s.out, in: s.in } : null,
    };
  });
}

/** THE TEAMS TO BUILD for one arena, as the Arena page and the agent tool
 *  both list them: the fours we fielded and their like-built swaps out of
 *  the champions we own, by the records of the battles Settings › Arena
 *  counts. `profiles` is `buildProfiles(log.battles)`, which both callers
 *  also show per champion — read once, not once per use. */
export function teamsToBuild(
  log: ArenaLog,
  kind: ArenaKind,
  h: LearnFrom,
  champions: readonly Pick<UiChampion, "typeId">[],
  profiles: ReadonlyMap<number, BuildProfile>,
): Recommended[] {
  const alike = (a: number, b: number) => {
    const pa = profiles.get(a);
    const pb = profiles.get(b);
    return pa && pb ? builtAlike(pa, pb) : 0;
  };
  return recommendTeams(
    groupRecords(observations(log, h), kind),
    [...new Set(champions.map((c) => baseTypeId(c.typeId)))],
    alike,
    TEAMS_TO_BUILD[kind],
  );
}
