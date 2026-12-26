/**
 * A made-up account big enough to LOOK like one — the README's pictures are
 * taken on it (`readme-shots.spec.ts`, `npm run readme:media`).
 *
 * The champions, sets and stats are the game's own (names, factions, base
 * sheets and kits from `docs/reference/data/hero-affinities.json`, portraits
 * from the local pack); the ACCOUNT is invented: its name, its ids, who
 * owns what and every roll on every piece; the arena opponents' names are
 * invented too. Nothing here comes from a real roster, and every number is drawn from a seeded generator, so two runs
 * take the same pictures.
 */
import artNames from "../fixtures/art-names.json" with { type: "json" };
import corpus from "../../docs/reference/data/hero-affinities.json" with { type: "json" };
import gameSurface from "../../shared/game-surface.json" with { type: "json" };
import skillCorpus from "../../docs/reference/data/skill-formulas.json" with { type: "json" };
import stageBook from "../../docs/reference/data/stage-lineups.json" with { type: "json" };
import { byArg, DEFAULT_RESPONSES, heroRow, levelingNow, SUMMONS_DOC } from "./tauri-mock";

const FIXED_SCALE: number = gameSurface.battle.fixedScale;

/** The roster: a corpus base id (variant 0, so its portrait ships) per
 *  champion. Order is the roster's order. */
const ROSTER_BASES = [
  4750, // Siphi the Lost Bride
  4420, // Duchess Lilitu
  3560, // Arbiter
  4630, // Tormin the Cold
  4760, // Rotos the Lost Groom
  3670, // Krisk the Ageless
  960, // Bad-el-Kazar
  6200, // Ninja
  4710, // Lydia the Deathsiren
  6740, // Mithrala Lifebane
  3600, // Teodor the Savant
  8010, // Gnut
  5010, // Scyl of the Drakes
  2160, // Valkyrie
  5770, // Sicia Flametongue
  1780, // Martyr
  4260, // Trunda Giltmallet
  6640, // Kalvalax
  6550, // Aleksandr the Sharpshooter
  3170, // Drexthar Bloodtwin
  440, // Septimus
  930, // Ma'Shalled
  1120, // Seeker
  4010, // High Khatun
  5300, // Fayne
  5600, // Uugo
  6280, // Venomage
  2800, // Doompriest
  4810, // Rector Drath
  4880, // Geomancer
  3870, // Deacon Armstrong
  6510, // Demytha
  4490, // Stag Knight
  130, // Royal Guard
  650, // Skullcrusher
  1510, // Kael
  40, // Coldheart
  3140, // Pain Keeper
  820, // Warmaiden
  30, // Apothecary
];

/** The team the Optimizer and the battle plan show: Clan Boss, Demon Lord. */
export const DEMO_TEAM = ["demo-cb"];
const TEAM_BASES = [4420, 4630, 3560, 960, 3670];

type CorpusHero = {
  id: number;
  name: string;
  shortName?: string;
  affinity: string;
  faction: string;
  rarity: string;
  role: string;
  kit: number[];
  stats: Record<string, number>;
  aura?: unknown[];
};
const HEROES = (corpus as unknown as { heroes: CorpusHero[] }).heroes;

const RARITY = { Common: 1, Uncommon: 2, Rare: 3, Epic: 4, Legendary: 5, Mythical: 6 } as const;

/** Mulberry32 — small, seeded, the same numbers on every machine. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A champion's top variant in the corpus: base id + 6 where it exists. */
function heroOf(base: number): CorpusHero {
  const variants = HEROES.filter((h) => Math.floor(h.id / 10) * 10 === base);
  const top = variants.sort((a, b) => b.id - a.id)[0];
  if (!top) throw new Error(`demo account: no corpus champion with base id ${base}`);
  return top;
}

export type DemoChampion = { id: number; hero: CorpusHero };
export const DEMO_CHAMPIONS: DemoChampion[] = ROSTER_BASES.map((base, i) => ({
  id: 101 + i,
  hero: heroOf(base),
}));

export const demoChampionId = (base: number) =>
  DEMO_CHAMPIONS.find((c) => Math.floor(c.hero.id / 10) * 10 === base)!.id;

export const DEMO_TEAM_IDS = TEAM_BASES.map(demoChampionId);

// ---- gear -------------------------------------------------------------------

/** Stat ids as the bridge sends them: 1 HP, 2 ATK, 3 DEF, 4 SPD, 5 RES,
 *  6 ACC, 7 C.RATE, 8 C.DMG. Percent values are fractions. */
type Stat = [id: number, flat: boolean];
const SLOT_MAINS: Record<number, Stat[]> = {
  1: [[1, true]], // helmet
  5: [[2, true]], // weapon
  6: [[3, true]], // shield
  3: [
    [7, false],
    [8, false],
    [1, false],
    [3, false],
    [2, false],
  ], // gauntlets
  2: [
    [1, false],
    [3, false],
    [2, false],
    [6, true],
    [5, true],
  ], // chestplate
  4: [
    [4, true],
    [1, false],
    [3, false],
    [5, true],
    [6, true],
  ], // boots
  7: [
    [1, false],
    [3, false],
    [2, false],
  ], // ring
  8: [
    [8, false],
    [1, false],
    [6, true],
    [3, false],
  ], // amulet
  9: [
    [6, true],
    [5, true],
    [1, false],
    [3, false],
  ], // banner
};
/** A level-16 six-star main stat. */
function mainValue([id, flat]: Stat): number {
  if (flat)
    return ({ 1: 3248, 2: 265, 3: 265, 4: 45, 5: 64, 6: 64 } as Record<number, number>)[id]!;
  return ({ 1: 0.6, 2: 0.6, 3: 0.6, 7: 0.6, 8: 0.8 } as Record<number, number>)[id]!;
}
/** One roll of a six-star substat, and what it may roll up to on a glyph. */
const SUB_ROLL: Record<string, [lo: number, hi: number]> = {
  "1:false": [0.05, 0.06],
  "2:false": [0.05, 0.06],
  "3:false": [0.05, 0.06],
  "4:true": [4, 6],
  "5:true": [8, 10],
  "6:true": [8, 10],
  "7:false": [0.04, 0.05],
  "8:false": [0.04, 0.07],
  "1:true": [200, 300],
  "2:true": [15, 20],
  "3:true": [15, 20],
};

function block(id: number, flat: boolean, value: number, level = 0, glyph = 0) {
  return {
    id,
    isAbsolute: flat ? 1 : 0,
    level,
    statValue: Math.round(value * FIXED_SCALE),
    mValue: 0,
    glyphValue: Math.round(glyph * FIXED_SCALE),
  };
}

/** What a champion of this role wants from a piece. */
const ROLE_SUBS: Record<string, string[]> = {
  Attack: ["4:true", "7:false", "8:false", "2:false", "6:true"],
  Defense: ["4:true", "3:false", "6:true", "1:false", "5:true"],
  Health: ["4:true", "1:false", "6:true", "3:false", "5:true"],
  Support: ["4:true", "6:true", "1:false", "3:false", "5:true"],
};
const ROLE_SETS: Record<string, number[][]> = {
  Attack: [
    [19, 7],
    [46, 4],
    [10, 6],
    [41, 2],
  ],
  Defense: [
    [4, 50],
    [9, 44],
    [34, 3],
    [51, 7],
  ],
  Health: [
    [9, 4],
    [43, 1],
    [15, 33],
  ],
  Support: [
    [4, 50],
    [34, 7],
    [9, 4],
    [51, 37],
  ],
};
const ALL_SUBS = Object.keys(SUB_ROLL);

let nextPieceId = 50_001;
function piece(
  r: () => number,
  slot: number,
  setKindId: number,
  heroId: number,
  wants: string[],
  pickMain: (mains: Stat[]) => Stat,
) {
  const main = pickMain(SLOT_MAINS[slot]!);
  const mainKey = `${main[0]}:${main[1]}`;
  const pool = [...wants, ...ALL_SUBS].filter(
    (k, i, a) => k !== mainKey && a.indexOf(k) === i && !(slot === 5 && k.startsWith("3:")),
  );
  const subs: string[] = [];
  for (const k of pool) {
    if (subs.length === 4) break;
    // Crit rate is wanted, but rarer: a damage dealer near 100 % is the norm.
    const chance = k === "7:false" ? 0.3 : wants.includes(k) ? 0.6 : 0.25;
    if (r() < chance) subs.push(k);
  }
  while (subs.length < 4) subs.push(pool.find((k) => !subs.includes(k))!);
  // Four upgrade rolls land on the subs, weighted to the first ones.
  const rolls = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) rolls[Math.floor(r() * r() * 4)]++;
  const secondary = subs.map((k, i) => {
    const [lo, hi] = SUB_ROLL[k]!;
    const [id, flat] = [Number(k.split(":")[0]), k.endsWith("true")];
    let v = 0;
    for (let n = 0; n <= rolls[i]!; n++) v += lo + r() * (hi - lo);
    const glyph =
      r() < 0.5 && !flat ? 0 : flat && id === 4 && r() < 0.6 ? 2 + Math.floor(r() * 3) : 0;
    return block(id, flat, flat ? Math.round(v) : Math.round(v * 100) / 100, rolls[i], glyph);
  });
  const accessory = slot >= 7;
  return {
    id: nextPieceId++,
    kindId: slot,
    setKindId: accessory ? 0 : setKindId,
    rankId: 6,
    rarityId: r() < 0.55 ? 5 : 4,
    level: 16,
    ascendLevel: 0,
    requiredFraction: 0,
    readOnly: false,
    heroId,
    isActivated: true,
    primary: block(main[0], main[1], mainValue(main)),
    secondary,
  };
}

function demoGear() {
  const r = rng(42);
  const pieces: ReturnType<typeof piece>[] = [];
  for (const c of DEMO_CHAMPIONS) {
    const role = c.hero.role;
    const wants = ROLE_SUBS[role] ?? ROLE_SUBS.Support!;
    const combos = ROLE_SETS[role] ?? ROLE_SETS.Support!;
    const [a, b] = combos[Math.floor(r() * combos.length)]!;
    const bigFirst = [a!, a!, a!, a!, b!, b!];
    const slots =
      c.hero.rarity === "Legendary" || c.hero.rarity === "Mythical"
        ? [5, 1, 6, 3, 2, 4, 7, 8, 9]
        : [5, 1, 6, 3, 2, 4];
    slots.forEach((slot, i) => {
      pieces.push(
        piece(r, slot, bigFirst[i % 6]!, c.id, wants, (mains) => {
          // SPD boots on everyone; crit mains only on a damage dealer.
          if (slot === 4) return mains[0]!;
          if (role === "Attack" && (slot === 3 || slot === 8)) return mains[0]!;
          const fit = mains.filter(([id]) => role === "Attack" || id < 7);
          return fit[Math.floor(r() * fit.length)]!;
        }),
      );
    });
  }
  // A vault of spare pieces nobody wears.
  for (let i = 0; i < 90; i++) {
    const role = ["Attack", "Defense", "Support", "Health"][i % 4]!;
    const combos = ROLE_SETS[role]!;
    const set = combos[Math.floor(r() * combos.length)]![Math.floor(r() * 2)]!;
    const slot = 1 + Math.floor(r() * 9);
    pieces.push(
      piece(r, slot, set, 0, ROLE_SUBS[role]!, (mains) => mains[Math.floor(r() * mains.length)]!),
    );
  }
  return pieces;
}

export const DEMO_GEAR = demoGear();

// ---- the store and the corpus answers --------------------------------------

/** What each champion wears: slot → piece id, the roster row's own shape. */
function wornBy(championId: number): Record<string, number> {
  return Object.fromEntries(
    DEMO_GEAR.filter((p) => p.heroId === championId).map((p) => [String(p.kindId), p.id]),
  );
}

const SHEET_FIELDS = Object.values(gameSurface.artifacts.statKinds) as string[];
/** The level-60, six-star sheet: the corpus's level-1 numbers times the
 *  game's own factor (HP is kept in fifteenths), as `heroSheetAt` scales
 *  them — close enough for a picture. */
function baseSheet(stats: Record<string, number>): number[] {
  const f = 11.012;
  return [
    Math.round(stats.hp! * 15 * f),
    Math.round(stats.atk! * f),
    Math.round(stats.def! * f),
    stats.spd!,
    stats.res!,
    stats.acc!,
    stats.critRate! / 100,
    stats.critDmg! / 100,
  ];
}
/** Two-piece stat sets, as a share of base or a flat amount, by stat id. */
const SET_STATS: Record<number, [stat: number, pct: number, flat: number]> = {
  1: [1, 0.15, 0],
  2: [2, 0.15, 0],
  3: [3, 0.15, 0],
  4: [4, 0.12, 0],
  5: [7, 0, 0.12],
  6: [8, 0, 0.2],
  7: [6, 0, 40],
  8: [5, 0, 40],
};
function gearSheet(
  championId: number,
  base: number[],
  worn = DEMO_GEAR.filter((p) => p.heroId === championId),
): number[] {
  const out = new Array(8).fill(0);
  const add = (b: { id: number; isAbsolute: number; statValue: number; glyphValue: number }) => {
    const v = (b.statValue + b.glyphValue) / FIXED_SCALE;
    const axis = b.id - 1;
    // Crit stats add straight to the fraction; other percents are a share of base.
    out[axis] += b.isAbsolute === 1 ? v : axis >= 6 ? v : v * base[axis]!;
  };
  const sets = new Map<number, number>();
  for (const p of worn) {
    add(p.primary);
    p.secondary.forEach(add);
    sets.set(p.setKindId, (sets.get(p.setKindId) ?? 0) + 1);
  }
  for (const [set, n] of sets) {
    const bonus = SET_STATS[set];
    if (!bonus) continue;
    const [stat, pct, flat] = bonus;
    out[stat - 1] += Math.floor(n / 2) * (pct * base[stat - 1]! + flat);
  }
  return out;
}
const toSheet = (axes: number[]) => Object.fromEntries(SHEET_FIELDS.map((f, i) => [f, axes[i]]));

function demoBonuses() {
  return {
    heroes: Object.fromEntries(
      DEMO_CHAMPIONS.map((c) => {
        const base = baseSheet(c.hero.stats);
        const gear = gearSheet(c.id, base);
        return [
          String(c.id),
          { base: toSheet(base), total: toSheet(gear), artifacts: toSheet(gear), masteries: {} },
        ];
      }),
    ),
  };
}

/** The relic a champion wears: the demo inventory's worn ones, one each,
 *  down the roster. */
type WornDemoRelic = {
  id: number;
  typeId: number;
  rank: number;
  level: number;
  /** Its gem slots as the roster reads them: the kind in a filled one. */
  stones: { shape: string; typeId?: number }[];
};

function champion(c: DemoChampion, r: () => number, relic?: WornDemoRelic) {
  const h = c.hero;
  return {
    ...(relic && {
      relic: {
        id: relic.id,
        typeId: relic.typeId,
        level: relic.level,
        rank: `${gameSurface.battle.setup.build.relicRankPrefix}${relic.rank}`,
        stones: relic.stones,
      },
    }),
    artifacts: wornBy(c.id),
    id: c.id,
    typeId: h.id,
    name: h.name,
    level: 60,
    grade: 6,
    rarity: RARITY[h.rarity as keyof typeof RARITY] ?? 5,
    ascendLevel: h.id % 10,
    empowerLevel: r() < 0.3 ? 4 : 0,
    blessingGrade: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    skills: h.kit.map((typeId) => ({ typeId, level: 9 })),
  };
}

export const DEMO_ACCOUNT_ID = "demo-account";

export function demoStore() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const r = rng(7);
  const inv = demoRelics();
  const kindOf = new Map(inv.stones.map((g) => [g.id, g.typeId]));
  const worn = inv.relics
    .filter((x) => x.equipped)
    .map((x) => ({
      ...x,
      stones: x.sockets.map((g) => ({
        shape: g.shape,
        ...(g.stoneId != null && { typeId: kindOf.get(g.stoneId) }),
      })),
    }));
  return {
    ...base,
    accountId: DEMO_ACCOUNT_ID,
    label: "Demo Account",
    artifacts: { artifacts: DEMO_GEAR },
    champions: { champions: DEMO_CHAMPIONS.map((c, i) => champion(c, r, worn[i])) },
    bonuses: demoBonuses(),
  };
}

export function demoHeroSearch() {
  return DEMO_CHAMPIONS.map((c) =>
    heroRow(
      c.hero.id,
      c.hero.name,
      c.hero.faction,
      c.hero.affinity.toLowerCase(),
      c.hero.rarity,
      c.hero.role,
    ),
  );
}

/** `hero_search` as the app gets it: the demo roster's champions, then
 *  every champion a place or the arena log fields (the game's own, named from the corpus) —
 *  the Places page names its line-ups from it. Those come as not
 *  collectible, so the Index keeps to the demo's own champions. */
export function demoGameHeroSearch() {
  const own = demoHeroSearch();
  const have = new Set(own.map((h) => h.id));
  const fielded = new Set(
    Object.values(
      (stageBook as unknown as { lineups: Record<string, { champions: number[][] }> }).lineups,
    ).flatMap((l) => l.champions.map((c) => c[0]!)),
  );
  // …and every champion the arena log fields, in her base form too (what
  // the record book counts her by).
  for (const t of DEMO_ARENA_TEAMS) for (const b of t.bases) fielded.add(heroOf(b).id);
  for (const h of own) fielded.add(Math.floor(h.id / 10) * 10);
  return [
    ...own,
    ...HEROES.filter((h) => fielded.has(h.id) && !have.has(h.id)).map((h) => ({
      ...heroRow(h.id, h.name, h.faction, h.affinity.toLowerCase(), h.rarity, h.role),
      collectible: false,
    })),
  ];
}

export function demoHeroStats() {
  return Object.fromEntries(
    DEMO_CHAMPIONS.map((c) => [
      String(c.hero.id),
      {
        ...c.hero.stats,
        boss: false,
        topAscension: 6,
        ...(c.hero.aura ? { aura: c.hero.aura } : {}),
      },
    ]),
  );
}

export const DEMO_ACCOUNT_VIEW = {
  level: 87,
  total_power: 8_420_000,
  has_alliance: true,
  name: "Demo Account",
  social_id: DEMO_ACCOUNT_ID,
  alliance_tag: "DEMO",
};

// ---- kits, a team with a battle plan, optimizer builds ---------------------

type CorpusSkill = {
  id: number;
  name: string;
  targets: string | null;
  cooldown: number;
  group: string;
};
const SKILLS = new Map(
  (skillCorpus as unknown as { skills: CorpusSkill[] }).skills.map((s) => [s.id, s]),
);
const SIDE: Record<string, string> = {
  AliveEnemies: "enemy",
  AllEnemies: "enemy",
  AliveEnemiesIncludeInvisible: "enemy",
  AliveAllies: "ally",
  AllAllies: "ally",
  AliveAlliesExceptProducer: "ally",
  AllAlliesExceptProducer: "ally",
  DeadAllies: "deadAlly",
  Producer: "selfcast",
};

/** `hero_kit` per type id: every castable skill of the demo roster, named as
 *  the game names it. */
export function demoKits(): Record<string, unknown[]> {
  return Object.fromEntries(
    DEMO_CHAMPIONS.map((c) => [
      String(c.hero.id),
      c.hero.kit.flatMap((id) => {
        const s = SKILLS.get(id);
        if (!s || s.group !== "Active") return [];
        return [
          {
            typeId: id,
            name: s.name,
            cooldown: s.cooldown,
            form: 1,
            side: SIDE[s.targets ?? ""] ?? "enemy",
            ...(s.targets?.endsWith("ExceptProducer") ? { excludesSelf: true } : {}),
          },
        ];
      }),
    ]),
  );
}

const typeOf = (championId: number) => DEMO_CHAMPIONS.find((c) => c.id === championId)!.hero;
function cast(
  id: string,
  championId: number,
  slot: number,
  target: unknown = { t: "gameDefault" },
) {
  const h = typeOf(championId);
  return {
    kind: "cast",
    id,
    champ: { type_id: h.id, name: h.name },
    skill: h.kit[slot]!,
    target,
  };
}
const hpBelow = (id: string, pct: number) => ({
  t: "cond",
  id,
  subject: { s: "self" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: pct },
});

/** The Clan Boss team the Teams and Optimizer pictures show, with a plan:
 *  open on the debuffs, keep the team alive, then let the game play on. */
export function demoTeams() {
  const [lilitu, tormin, arbiter, bek, krisk] = DEMO_TEAM_IDS as [
    number,
    number,
    number,
    number,
    number,
  ];
  const plan = [
    cast("c1", tormin, 1),
    cast("c2", bek, 1),
    cast("c3", arbiter, 1),
    {
      kind: "if",
      id: "i1",
      cond: { t: "group", id: "g1", op: "and", terms: [hpBelow("k1", 40)] },
      then: [cast("c4", lilitu, 1), cast("c5", krisk, 2)],
      else: [cast("c6", krisk, 1)],
    },
    {
      kind: "if",
      id: "i2",
      cond: { t: "group", id: "g2", op: "and", terms: [hpBelow("k2", 25)] },
      then: [cast("c7", arbiter, 2)],
      else: [],
    },
    { kind: "a1", id: "x1", target: { t: "gameDefault" } },
  ];
  const order = DEMO_TEAM_IDS;
  const team = {
    name: "Demon Lord UNM",
    color: "#c9a24b",
    unnamed: false,
    group: null,
    order,
    entries: Object.fromEntries(order.map((id) => [String(id), { savedAt: 1, gear: wornBy(id) }])),
    plan: null,
    battle: {
      place: { t: "clanBoss", boss: "demonLord", difficulty: "UltraNightmare", stageId: 4019021 },
      how: { way: "plan", superRaid: false },
      swap_rules: [],
      lead: null,
      plan,
      battleGoal: { during: [], atEnd: [], retry: { max: 2, then: "accept" } },
    },
  };
  const arena = {
    ...team,
    name: "Arena speed",
    color: "#5b8def",
    order: [demoChampionId(6200), demoChampionId(4750), demoChampionId(3600), demoChampionId(5770)],
    entries: {},
    battle: { ...team.battle, place: { t: "arena", max_team_power: null }, plan: [] },
  };
  return {
    order: ["demo-cb", "demo-arena"],
    teams: { "demo-cb": team, "demo-arena": arena },
    groups: [],
  };
}

/** A finished optimizer run for one champion: the top builds out of the
 *  vault, scored on SPD then HP and DEF, ranked best first. */
export function demoRun(championId: number) {
  const c = DEMO_CHAMPIONS.find((x) => x.id === championId)!;
  const base = baseSheet(c.hero.stats);
  const r = rng(championId);
  const bySlot = new Map<number, typeof DEMO_GEAR>();
  const score = (t: number[]) => t[3]! * 40 + t[0]! / 120 + t[2]! / 8;
  const worth = (p: (typeof DEMO_GEAR)[number]) => score(gearSheet(championId, base, [p]));
  for (const p of DEMO_GEAR) bySlot.set(p.kindId, [...(bySlot.get(p.kindId) ?? []), p]);
  for (const list of bySlot.values()) list.sort((a, b) => worth(b) - worth(a));
  const pad = (a: number[]) => [...a, ...new Array(16 - a.length).fill(0)];
  const builds = Array.from({ length: 12 }, () => {
    const pieces = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => {
      // Each slot's five best pieces for her, the better ones more often:
      // a run's top builds share most of their gear.
      const best = bySlot.get(slot)!.slice(0, 5);
      return best[Math.floor(r() * r() * best.length)]!;
    });
    const gear = gearSheet(championId, base, pieces);
    const totals = base.map((b, i) => b + gear[i]!);
    const sets = new Map<number, number>();
    for (const p of pieces)
      if (p.setKindId) sets.set(p.setKindId, (sets.get(p.setKindId) ?? 0) + 1);
    return {
      score: Math.round(score(totals)),
      piece_ids: pieces.map((p) => p.id),
      ascends: pieces.map(() => null),
      shapes: pieces.map(() => null),
      totals: pad(totals),
      gear: pad(gear),
      sets: [...sets.entries()],
      damage: null,
    };
  }).sort((a, b) => b.score - a.score);
  const worn = gearSheet(championId, base);
  return { builds, currentScore: Math.round(score(base.map((b, i) => b + worn[i]!))) };
}

// ---- Home, Shard Tracker, Relics, Arena stats, Routine ---------------------

/** Home's board: what the demo account holds, every count made up. */
export function demoBoard() {
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  return {
    ...board,
    account: DEMO_ACCOUNT_VIEW,
    resources: {
      Energy: 412,
      Silver: 48_250_000,
      Gem: 21_840,
      AutoBattleTicket: 36,
      Token: 18,
      Arena3x3Token: 11,
      LiveArenaToken: 7,
      Medal_Bronze: 2_840,
      Medal_Silver: 1_120,
      Medal_Gold: 390,
      AllianceBossKey: 2,
      AllianceHydraKey: 3,
      AllianceChimeraKey: 1,
      AllianceCoin: 4_600,
      DoomTowerGoldKey: 4,
      DoomTowerSilverKey: 9,
      Orb_MagicLow: 260,
      Orb_MagicMid: 140,
      Orb_MagicHigh: 41,
      Orb_ForceLow: 310,
      Orb_ForceMid: 96,
      Orb_ForceHigh: 28,
      Orb_SpiritLow: 280,
      Orb_SpiritMid: 120,
      Orb_SpiritHigh: 33,
      Orb_VoidLow: 190,
      Orb_VoidMid: 72,
      Orb_VoidHigh: 19,
      Orb_ArcaneLow: 820,
      Orb_ArcaneMid: 410,
      Orb_ArcaneHigh: 160,
      Meteor: 640,
    },
    shards: {
      Mystery: 214,
      Ancient: 37,
      Void: 6,
      Legendary: 3,
      Mythical: 1,
      HeroSummonToken: 30,
      HeroLevelUpItemMagic: 12,
      HeroLevelUpItemForce: 9,
      HeroRankUpItemGrade3: 6,
      HeroRankUpItemGrade4: 2,
    },
    read_ms: 1,
  };
}

/** Base forms with a portrait. */
const PORTRAITS = new Set(artNames.champs.map(Number));

/** The Shard Tracker's document: the game's own summon rules (the mock's),
 *  made-up counts and a history of summons. A summon brings any champion of
 *  its rarity, not only the roster's, so each is drawn from the corpus at
 *  the rarity it is listed with. */
export function demoSummons() {
  const r = rng(11);
  const pick = (rarity: string) => {
    const list = HEROES.filter(
      (h) => h.rarity === rarity && h.id % 10 === 0 && PORTRAITS.has(h.id),
    );
    const hero = list[Math.floor(r() * list.length)];
    if (!hero) throw new Error(`demo account: no ${rarity} champion with a portrait`);
    return hero;
  };
  const summon = (atMs: number, kind: string, rarity: string, took?: number) => {
    const hero = pick(rarity);
    return {
      atMs,
      kind,
      heroId: 5000 + Math.floor(r() * 4000),
      typeId: hero.id,
      rarity,
      unsure: false,
      ...(took ? { took } : {}),
    };
  };
  const now = Date.now();
  const history = [
    ...Array.from({ length: 10 }, (_, i) =>
      summon(now - i * 60_000, "Ancient", i === 3 ? "Epic" : i === 7 ? "Legendary" : "Rare"),
    ),
    ...Array.from({ length: 6 }, (_, i) =>
      summon(now - 3_600_000 - i * 60_000, "Void", i === 2 ? "Epic" : "Rare"),
    ),
    summon(now - 7_200_000, "Legendary", "Legendary", 9),
    summon(now - 7_300_000, "Legendary", "Epic"),
    ...Array.from({ length: 10 }, (_, i) =>
      summon(now - 9_000_000 - i * 60_000, "Mystery", i === 4 ? "Rare" : "Uncommon"),
    ),
    summon(now - 10_000_000, "Mythical", "Epic"),
  ];
  return {
    ...SUMMONS_DOC,
    counts: {
      Ancient: { Epic: 6, Legendary: 163 },
      Void: { Epic: 14, Legendary: 121 },
      Legendary: { Legendary: 7 },
      Mythical: { Legendary: 38, Mythical: 142 },
      HeroSummonToken: { Legendary: 12 },
      ParticleSummon: { Mythical: 9 },
    },
    history,
    seen: { Ancient: 412, Void: 96, Legendary: 18, Mythical: 22, Mystery: 640 },
    hits: {
      Ancient: { Rare: 372, Epic: 36, Legendary: 4 },
      Void: { Rare: 86, Epic: 9, Legendary: 1 },
      Legendary: { Epic: 16, Legendary: 2 },
      Mythical: { Rare: 17, Epic: 5 },
      Mystery: { Common: 470, Uncommon: 161, Rare: 9 },
    },
  };
}

/** The Relics page's inventory: relics of the game's corpus at made-up
 *  ranks and levels, gemstones in some of their slots. */
export function demoRelics() {
  const r = rng(23);
  const shapes = ["Circle", "Triangle", "Square", "Diamond", "Pentagon"];
  // Corpus relic kinds: rarity picks the rank they reached.
  const kinds = [1, 2, 2, 3, 4, 10, 11, 12, 12, 16, 17, 19, 20, 21, 25, 27, 29, 31, 41, 43, 45, 47];
  let stone = 900;
  const stones: { id: number; typeId: number; equipped: boolean }[] = [];
  const relics = kinds.flatMap((typeId, k) =>
    Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => {
      const rank = 1 + Math.floor(r() * 5);
      const sockets = Array.from({ length: Math.min(3, rank) }, (_, s) => {
        const filled = r() < 0.5;
        if (filled) stones.push({ id: ++stone, typeId: 1 + Math.floor(r() * 30), equipped: true });
        return { shape: shapes[(k + s) % shapes.length]!, stoneId: filled ? stone : null };
      });
      return {
        id: 3000 + k * 10 + i,
        typeId,
        rank,
        level: Math.floor(r() * (rank * 3 + 1)),
        equipped: i === 0 && r() < 0.6,
        sockets,
      };
    }),
  );
  for (let i = 0; i < 14; i += 1)
    stones.push({ id: ++stone, typeId: 1 + Math.floor(r() * 60), equipped: false });
  const chain = DEMO_RELIC_CHAIN.map((c) => ({ ...c, equipped: false, sockets: [] }));
  // No rank 3 Basalt: the chain's rank 3 food is relics, one made on the way.
  return { relics: [...relics, ...chain], stones, basalt: [41, 23, 0, 3, 4], starstones: 18_400 };
}

/** The README's rank 6 example: a Golden Elixir (Epic) at the top of rank 3,
 *  and the food marked for it by hand — a Rare at rank 2 the run ranks up to
 *  3 first, a Rare and an Epic at rank 3, an Epic at rank 4 and a Legendary
 *  at rank 5. With Basalt of rank 4 and 5 allowed it reaches rank 6. */
export const DEMO_RELIC_TARGET = 4000;
const DEMO_RELIC_CHAIN = [
  { id: DEMO_RELIC_TARGET, typeId: 12, rank: 3, level: 9 },
  { id: 4001, typeId: 1, rank: 2, level: 6 },
  { id: 4002, typeId: 2, rank: 3, level: 0 },
  { id: 4003, typeId: 11, rank: 3, level: 0 },
  { id: 4004, typeId: 10, rank: 4, level: 0 },
  { id: 4005, typeId: 16, rank: 5, level: 0 },
];

const ofRarity = (name: string) => ({ rarity: { __set: [name] } });
/** The demo's relic plan: the rules a new account starts with
 *  (`DEFAULT_RULES` in `src/relicPlan.ts`, repeated here as stored data),
 *  and the chain's food marked by hand. */
export function demoRelicPlan() {
  return {
    version: 3,
    rules: [
      { id: 100, hand: true },
      { id: 1, verdict: "keep", count: { kind: "all" }, where: ofRarity("Mythical") },
      { id: 2, verdict: "keep", count: { kind: "all" }, where: ofRarity("Legendary") },
      { id: 3, verdict: "keep", count: { kind: "bestEach", n: 12 }, where: ofRarity("Epic") },
      { id: 4, verdict: "keep", count: { kind: "bestEach", n: 6 }, where: ofRarity("Rare") },
      { id: 5, verdict: "food", count: { kind: "all" }, where: {} },
    ],
    marks: Object.fromEntries(
      DEMO_RELIC_CHAIN.filter((c) => c.id !== DEMO_RELIC_TARGET).map((c) => [c.id, "food"]),
    ),
    plans: [],
  };
}

const OPPONENTS = [
  "Brimstone Kate",
  "Owl of Teleria",
  "Saltmarsh Duke",
  "Ninefold",
  "Velvet Warden",
  "Quietmoon",
  "Ashen Grumble",
  "Copperleaf",
  "Thorn & Tide",
  "Mossbeard",
  "Lantern Fox",
  "Grimwater",
  "Duskpetal",
  "Ironquill",
];

/** The game's saved arena teams of the demo account (positive ids). */
export const DEMO_ARENA_TEAMS = [
  { id: 1, name: "Arena speed", bases: [6200, 4750, 3600, 5770] },
  { id: 2, name: "Arena nuke", bases: [3560, 6740, 4710, 5010] },
  { id: 3, name: "Arena tank", bases: [2160, 4630, 1780, 4260] },
];

/** `arena_saved_teams`: the saved teams above, by roster id. */
export function demoArenaSavedTeams() {
  return DEMO_ARENA_TEAMS.map((t) => ({
    id: t.id,
    name: t.name,
    position: t.id,
    heroIds: t.bases.map(demoChampionId),
  }));
}

/** Today's routine run started this long ago; its Classic Arena step
 *  played this many battles. */
const RUN_AGO_MS = 3 * 3_600_000;
const ARENA_TODAY = 11;

/** The instant the demo's day reads against: now, but never so early that
 *  today's run (`RUN_AGO_MS` back) began yesterday. Between midnight and
 *  then, the log read "Nothing played today". The page's clock is set to
 *  it (`demoClock`), so it is past every other made-up time as well. */
export const demoNow = () => Math.max(Date.now(), new Date().setHours(0, 0, 0, 0) + RUN_AGO_MS);

/** Sets the page's clock to `demoNow()` (it runs on from there) and answers
 *  it: pass it to `demoArenaLog` and `demoLegLog`. Before `page.goto`. */
export async function demoClock(page: import("@playwright/test").Page): Promise<number> {
  const now = demoNow();
  await page.clock.setSystemTime(now);
  return now;
}

/** A month of Classic Arena battles: made-up opponents with defences from
 *  the game's champions, our saved teams, a win now and then lost. */
export function demoArenaLog(now = Date.now()) {
  const r = rng(31);
  const typeIds = DEMO_CHAMPIONS.map((c) => c.hero.id);
  const four = () => Array.from({ length: 4 }, () => typeIds[Math.floor(r() * typeIds.length)]!);
  const defences = OPPONENTS.map(() => four());
  // The fights draw from their own stream, so the battles above stay as
  // they were.
  const f = rng(97);
  /** One side's end-of-battle table: made-up damage, taken and healed. */
  const side = (champs: number[], ally: boolean, lost: boolean, turns: number) =>
    champs.map((typeId) => {
      const tried = Math.floor(f() * 12);
      return {
        typeId,
        ally,
        dealt: Math.floor(20_000 + f() * 180_000),
        taken: Math.floor(15_000 + f() * 120_000),
        healed: f() < 0.4 ? Math.floor(f() * 60_000) : 0,
        tried,
        landed: Math.floor(tried * (0.4 + f() * 0.6)),
        resisted: Math.floor(f() * 4),
        turns: Math.max(1, Math.floor(turns / 3 + f() * 4)),
        kills: Math.floor(f() * 2),
        died: lost || f() < 0.3,
        buffs: Math.floor(f() * 6),
        skills: [],
      };
    });
  const battles = Array.from({ length: 64 }, (_, i) => {
    const o = Math.floor(r() * OPPONENTS.length);
    const team = DEMO_ARENA_TEAMS[i % 3 === 2 ? 1 : 0]!;
    const chance = 0.35 + r() * 0.6;
    // The first ones are today's routine run (`demoLegLog`): 9 won, 2 lost.
    const today = i < ARENA_TODAY;
    const won = today ? i !== 3 && i !== 8 : r() < chance;
    const ours = team.bases.map((b) => heroOf(b).id);
    const turns = 10 + Math.floor(f() * 20);
    return {
      id: `demo-b${i}`,
      kind: "classic",
      atMs: today
        ? now - RUN_AGO_MS + (60 - i * 4) * 60_000
        : now - i * 9 * 3_600_000 - Math.floor(r() * 3_600_000),
      enemyId: 7000 + o,
      enemyName: OPPONENTS[o]!,
      enemyTeams: [defences[o]!],
      enemyPower: 180_000 + Math.floor(r() * 120_000),
      enemyAccountPower: 3_000_000 + Math.floor(r() * 6_000_000),
      teams: [{ id: team.id, name: team.name, champs: ours }],
      myPower: 260_000 + Math.floor(r() * 20_000),
      won,
      points: won ? 7 + Math.floor(r() * 6) : -(2 + Math.floor(r() * 4)),
      rounds: [],
      chance,
      why: [
        {
          p: chance,
          n: 12 + Math.floor(f() * 40),
          plusMinus: 6 + Math.floor(f() * 10),
          parts: [
            { k: "usual", p: 0.5 + f() * 0.2, n: 30 },
            { k: "power", ratio: 0.9 + f() * 0.4, points: Math.round((f() - 0.4) * 20) },
          ],
        },
      ],
      tryN: 1,
      battleMs: 40_000 + Math.floor(r() * 80_000),
      how: "auto",
      fights: [
        {
          key: `demo-f${i}`,
          turns,
          quick: false,
          units: [...side(ours, true, !won, turns), ...side(defences[o]!, false, won, turns)],
          builds: [],
        },
      ],
      picked: [],
      draft: null,
    };
  });
  // Today's Tag Team series (the routine's third step, `demoLegLog`): 4
  // won, 1 lost, 52 points, each of our three saved teams in its round.
  const tagPoints = [14, 12, -3, 15, 14];
  const three = () => Array.from({ length: 3 }, () => typeIds[Math.floor(r() * typeIds.length)]!);
  const tagTeam = tagPoints.map((points, i) => {
    const o = (i * 3 + 1) % OPPONENTS.length;
    const won = points > 0;
    const rounds = won ? [true, i % 2 === 0, true] : [false, true, false];
    return {
      id: `demo-tag${i}`,
      kind: "tagTeam",
      atMs: now - RUN_AGO_MS + (61 + i * 2) * 60_000,
      enemyId: 7000 + o,
      enemyName: OPPONENTS[o]!,
      enemyTeams: [three(), three(), three()],
      enemyPower: 520_000 + Math.floor(r() * 120_000),
      enemyAccountPower: 3_000_000 + Math.floor(r() * 6_000_000),
      teams: DEMO_ARENA_TEAMS.map((team) => ({
        id: team.id,
        name: team.name,
        champs: team.bases.slice(0, 3).map((b) => heroOf(b).id),
      })),
      myPower: 600_000 + Math.floor(r() * 40_000),
      won,
      points,
      rounds,
      chance: 0.55 + r() * 0.35,
      why: [],
      tryN: 1,
      battleMs: 150_000 + Math.floor(r() * 90_000),
      how: "auto",
      fights: [],
      picked: [],
      draft: null,
    };
  });
  // One enemy champion left out of the win chance by hand (the Matchups
  // tab's "Left out" mark): the one met most, so it has a row there. Kept
  // by its base type id, as the tab's menu leaves one out (`baseTypeId`).
  const met = new Map<number, number>();
  for (const b of battles)
    for (const id of b.enemyTeams[0]!) {
      const base = Math.floor(id / 10) * 10;
      met.set(base, (met.get(base) ?? 0) + 1);
    }
  const leftOut = [[...met].sort((a, b) => b[1] - a[1])[0]![0]];
  return { battles: [...tagTeam, ...battles], avoided: [], gems: [], defences: [], leftOut };
}

/** A long Classic Arena "Avoided enemies" list: made-up enemies, one a day. */
export function demoAvoided(now = Date.now(), count = 60) {
  const r = rng(53);
  const typeIds = DEMO_CHAMPIONS.map((c) => c.hero.id);
  return Array.from({ length: count }, (_, i) => ({
    kind: "classic",
    enemyId: 90_000 + i,
    name: `${OPPONENTS[i % OPPONENTS.length]} ${i + 1}`,
    teams: [Array.from({ length: 4 }, () => typeIds[Math.floor(r() * typeIds.length)]!)],
    power: 180_000 + Math.floor(r() * 90_000),
    lostAtMs: now - (i + 1) * 3_600_000,
    losses: 1 + (i % 3),
    byHand: i % 7 === 0,
  }));
}

/** Farm runs with a long "What happened": its card alone in its column. */
export function demoFarmRuns(now = Date.now(), count = 8) {
  return {
    list: Array.from({ length: count }, (_, i) => {
      const startedMs = now - (i + 1) * 86_400_000;
      return {
        id: `demo-run-${i}`,
        startedMs,
        endedMs: startedMs + 3_600_000,
        ending: "done",
        why: null,
        farms: [
          {
            farmId: "demo-farm",
            name: "Dragon 25",
            battles: 60,
            won: 60,
            energy: 960,
            end: "rule",
            rule: { kind: "battles", count: 60 },
            short: null,
            missing: [],
            rankUpsWaiting: 0,
            spent: [],
          },
        ],
        log: Array.from({ length: 80 }, (_, n) => ({
          atMs: startedMs + n * 45_000,
          k: "bought",
          farm: 0,
          count: 130,
          gems: 40,
        })),
      };
    }),
  };
}

/** `arena_board`: the demo's Classic Arena list — the log's opponents with
 *  their defences, ten of them. `beaten`: every one beaten already, and a
 *  new list dearer than the routine's gems a day, so the step waits for the
 *  free one; else the first two only. `listAtMs`: when the list last
 *  changed (`arena_free_refresh` answers the same). */
export function demoArenaBoard(beaten: boolean, listAtMs: number, now = Date.now()) {
  const seen = new Map<number, ReturnType<typeof demoArenaLog>["battles"][number]>();
  for (const b of demoArenaLog(now).battles.filter((x) => x.kind === "classic"))
    if (!seen.has(b.enemyId)) seen.set(b.enemyId, b);
  return {
    kind: "classic",
    enemies: [...seen.values()].slice(0, 10).map((b, row) => {
      const won = beaten || row < 2;
      return {
        row,
        userId: b.enemyId,
        name: b.enemyName,
        teamPower: b.enemyPower,
        accountPower: b.enemyAccountPower,
        status: won ? "won" : "none",
        playable: !won,
        teams: b.enemyTeams,
      };
    }),
    freeRefresh: false,
    freeRefreshIn: "38m 12s",
    freeRefreshSecs: 2292,
    refreshedMs: listAtMs,
    refreshGems: 500,
    tokens: 18,
  };
}

/** The Clan Boss team as a routine step names it: `appTeamNumber` of
 *  `src/arenaPlan.ts`, written out because that module's imports do not
 *  load under Playwright's runner. */
const APP_TEAM_CB = (() => {
  let h = 0x811c9dc5;
  for (const ch of "demo-cb") h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return -(((h >>> 0) >>> 1) + 1);
})();

/** One routine of several steps: the Clan Boss team, the arenas, the keys. */
export function demoRoutines() {
  return {
    list: [
      {
        id: "demo-daily",
        name: "Daily",
        steps: [
          { id: "s1", k: "clanBoss", teamId: APP_TEAM_CB },
          { id: "s2", k: "arena", kind: "classic", teamIds: [1, 2] },
          { id: "s3", k: "arena", kind: "tagTeam", teamIds: [1, 2, 3] },
          {
            id: "s4",
            k: "team",
            teamId: "demo-cb",
            times: 3,
            stopAfterMisses: 1,
            how: { way: "plan", superRaid: false },
            skipped: false,
            gear: true,
            maxMinutes: 10,
          },
          { id: "s5", k: "factionWars" },
          { id: "s6", k: "doomTower" },
        ],
      },
    ],
    currentId: "demo-daily",
  };
}

/** Today's routine log: the run that played this morning, step by step,
 *  in the words the run writes (`keyLeg.stageOf`, `keyLeg.floorOf`). */
export function demoLegLog(now = Date.now()) {
  const cb = DEMO_TEAM_IDS;
  const fw = [4750, 4760, 4710, 6740, 3600].map(demoChampionId);
  const dt = [3560, 4630, 960, 2160, 1780].map(demoChampionId);
  const start = now - RUN_AGO_MS;
  const classic = demoArenaLog(now)
    .battles.filter((b) => b.kind === "classic")
    .slice(0, ARENA_TODAY);
  const points = classic.reduce((sum, b) => sum + b.points, 0);
  const at = (min: number) => start + min * 60_000;
  const battle = (min: number, text: string, heroIds: number[], won: boolean, s: number) => ({
    atMs: at(min),
    text,
    heroIds,
    won,
    battleMs: s * 1000,
    turns: Math.round(s / 3),
  });
  const done = (won: number, lost: number, points = 0) => ({
    state: "done",
    ending: "done",
    won,
    lost,
    points,
    note: "",
  });
  return {
    legs: {
      s1: [
        battle(2, "Ultra Nightmare", cb, true, 412),
        battle(10, "Ultra Nightmare", cb, true, 398),
        battle(18, "Nightmare", cb, true, 240),
      ],
      s4: [
        battle(70, "Demon Lord UNM", cb, true, 405),
        battle(78, "Demon Lord UNM", cb, true, 401),
      ],
      s5: [
        battle(90, "Sacred Order · stage 21", fw, true, 96),
        battle(93, "Sacred Order · stage 21", fw, true, 88),
        battle(97, "Undead Hordes · stage 18", fw, false, 140),
        battle(101, "Undead Hordes · stage 18", fw, true, 121),
      ],
      s6: [
        battle(110, "Hard · floor 87", dt, true, 74),
        battle(113, "Hard · floor 88", dt, true, 81),
        battle(117, "Hard · floor 89", dt, false, 133),
      ],
    },
    runs: {
      "demo-daily": {
        startedMs: start,
        endedMs: at(120),
        steps: {
          s1: done(3, 0),
          s2: done(9, 2, points),
          s3: done(4, 1, 52),
          s4: done(2, 0),
          s5: done(3, 1),
          s6: done(2, 1),
        },
      },
    },
    lost: [],
  };
}

// ---- a Clan Boss battle, recorded turn by turn ------------------------------

const BOSS = { id: 9, typeId: 22296, name: "Demon Lord" };
const skillName = (id: number) => SKILLS.get(id)?.name ?? null;

/** One effect on a unit, drawn by the game's sprite name. */
function effect(
  typeId: number,
  name: string,
  icon: string,
  buff: boolean,
  turns: number,
  more: Record<string, unknown> = {},
) {
  return {
    name,
    kind: icon,
    icon,
    category: buff ? "StatusBuff" : "StatusDebuff",
    type_id: typeId,
    turn_left: turns,
    lifetime: 3,
    producer_id: 1,
    skill_type_id: 0,
    shield_value: null,
    ignore_def_value: null,
    counter: null,
    initial_counter: null,
    ...more,
  };
}

/** The Clan Boss team against the Demon Lord on Ultra Nightmare, the
 *  recorder's history of every turn so far and the board as it stands. A
 *  turn-meter walk decides who acts; every number is drawn from a seed. */
export function demoBattle() {
  const r = rng(41);
  const speeds = [192, 176, 268, 214, 179];
  const team = DEMO_TEAM_IDS.map((id, i) => {
    const h = typeOf(id);
    return {
      id: i + 1,
      rosterId: id,
      hero: h,
      speed: speeds[i]!,
      hp: 48_000 + Math.floor(r() * 14_000),
    };
  });
  const bossKit = heroOf(22290).kit.filter((k) => SKILLS.get(k)?.group === "Active");
  const kitOf = (kit: number[]) =>
    kit
      .filter((k) => SKILLS.get(k)?.group === "Active")
      .map((k) => [k, skillName(k)] as [number, string | null]);
  const debuffOnBoss = (
    by: (typeof team)[number],
    kind: string,
    name: string,
    resisted = false,
  ) => ({
    unitName: BOSS.name,
    unitIsPlayer: false,
    unitTypeId: BOSS.typeId,
    unitOwnerId: 1,
    unitId: BOSS.id,
    kind,
    name,
    typeId: 1,
    turns: 2,
    resisted,
    byOwnerId: 0,
    byId: by.id,
    byTypeId: by.hero.id,
    byName: null,
  });
  const tm = new Map<number, number>([
    ...team.map((u) => [u.id, 0] as [number, number]),
    [BOSS.id, 0],
  ]);
  const speedOf = (id: number) => (id === BOSS.id ? 190 : team[id - 1]!.speed);
  const history: Record<string, unknown>[] = [];
  const dealt = new Map<number, number>();
  let bossTurn = 0;
  let round = 1;
  while (history.length < 96) {
    for (const [id, v] of tm) tm.set(id, v + speedOf(id) * 0.07);
    const [actor] =
      [...tm.entries()].filter(([, v]) => v >= 100).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (actor == null) continue;
    tm.set(actor, 0);
    const index = history.length;
    const base = {
      index,
      exact: true,
      turn: index + 1,
      round,
      skipped: false,
      deltas: [],
      expired: [],
      deaths: [],
    };
    if (actor === BOSS.id) {
      bossTurn += 1;
      const skill = bossKit[bossTurn % 3]!;
      // An AoE: each of ours takes a share, as the board's HP moves.
      const deltas = team.map((u) => ({
        ownerId: 0,
        id: u.id,
        name: u.hero.name,
        isPlayer: true,
        damage: 2_000 + Math.floor(r() * 3_500),
        heal: 0,
        turnMeter: 0,
      }));
      history.push({
        ...base,
        actorTypeId: BOSS.typeId,
        actorName: BOSS.name,
        actorIsPlayer: false,
        actorId: BOSS.id,
        actorOwnerId: 1,
        actorTurn: bossTurn,
        skillTypeId: skill,
        actorKit: kitOf(heroOf(22290).kit),
        targetName: null,
        targetTypeId: 0,
        swept: true,
        deltas,
        credits: [
          { ownerId: 1, id: BOSS.id, dealt: deltas.reduce((a, d) => a + d.damage, 0), healed: 0 },
        ],
        applied: [],
      });
      if (bossTurn % 3 === 0) round += 1;
      continue;
    }
    const u = team[actor - 1]!;
    const kit = u.hero.kit.filter((k) => SKILLS.get(k)?.group === "Active");
    const skill = kit[r() < 0.6 ? 0 : Math.min(kit.length - 1, 1 + Math.floor(r() * 2))]!;
    const hit = Math.floor((u.hero.name === "Bad-el-Kazar" ? 420_000 : 180_000) * (0.6 + r()));
    const heals = u.hero.name === "Krisk the Ageless" || u.hero.name === "Duchess Lilitu";
    dealt.set(u.id, (dealt.get(u.id) ?? 0) + hit);
    const applied =
      u.hero.name === "Bad-el-Kazar"
        ? [
            debuffOnBoss(u, "ContinuousDamage", "Poison"),
            debuffOnBoss(u, "ContinuousDamage", "Poison", r() < 0.2),
          ]
        : u.hero.name === "Tormin the Cold"
          ? [debuffOnBoss(u, "DecreaseDefence", "Decrease DEF", r() < 0.15)]
          : u.hero.name === "Duchess Lilitu"
            ? [debuffOnBoss(u, "DecreaseAttack", "Decrease ATK", r() < 0.1)]
            : [];
    history.push({
      ...base,
      actorTypeId: u.hero.id,
      actorName: u.hero.name,
      actorIsPlayer: true,
      actorId: u.id,
      actorOwnerId: 0,
      skillTypeId: skill,
      actorKit: kitOf(u.hero.kit),
      targetName: BOSS.name,
      targetTypeId: BOSS.typeId,
      credits: [
        { ownerId: 0, id: u.id, dealt: hit, healed: heals ? 6_000 + Math.floor(r() * 9_000) : 0 },
      ],
      applied,
    });
  }
  const taken = [...dealt.values()].reduce((a, b) => a + b, 0);
  const unit = (
    id: number,
    typeId: number,
    name: string,
    ownerId: number,
    stats: Record<string, number>,
    kit: number[],
    effects: unknown[],
    hp: number,
    damageTaken: number,
    turnMeter: number,
    turnCount: number,
    rosterId?: number,
  ) => {
    const skills = kit
      .filter((k) => SKILLS.get(k)?.group === "Active")
      .map((k, i) => ({
        name: skillName(k),
        type_id: k,
        cooldown: i === 0 ? 0 : Math.floor(r() * 3),
        max_cooldown: i === 0 ? 0 : 3 + i,
        level: 6,
        rank: 1,
        priority: 0,
        is_starter: i === 0,
        disabled: false,
      }));
    return {
      slot: id,
      id,
      name,
      short_name: name,
      type_id: typeId,
      level: 60,
      grade: 6,
      ascension: typeId % 10,
      owner_id: ownerId,
      hp,
      damage_taken: damageTaken,
      turn_meter: turnMeter,
      turn_count: turnCount,
      stats,
      base_stats: {},
      skills,
      kit_skill_ids: skills.map((s) => s.type_id),
      status: [],
      effects,
      relic_type: 0,
      empower_level: 0,
      blessing_id: 0,
      ...(rosterId ? { inventory_hero_id: rosterId } : {}),
    };
  };
  const buffs = [
    [
      effect(1, "Increase ATK", "StatusIncreaseAttack", true, 2),
      effect(2, "Increase DEF", "StatusIncreaseDefence", true, 2),
    ],
    [
      effect(3, "Unkillable", "Unkillable", true, 1),
      effect(2, "Increase DEF", "StatusIncreaseDefence", true, 2),
    ],
    [
      effect(4, "Shield", "Shield", true, 2, { shield_value: 18_400 }),
      effect(5, "Continuous Heal", "ContinuousHeal", true, 2),
    ],
    [
      effect(1, "Increase ATK", "StatusIncreaseAttack", true, 1),
      effect(3, "Unkillable", "Unkillable", true, 1),
    ],
    [
      effect(5, "Continuous Heal", "ContinuousHeal", true, 2),
      effect(2, "Increase DEF", "StatusIncreaseDefence", true, 1),
    ],
  ];
  const turns = (id: number) => history.filter((h) => h.actorId === id).length;
  const ours = team.map((u, i) =>
    unit(
      u.id,
      u.hero.id,
      u.hero.name,
      0,
      {
        Health: u.hp,
        Attack: 3_200,
        Defence: 3_900,
        Speed: u.speed,
        Resistance: 240,
        Accuracy: 260,
      },
      u.hero.kit,
      buffs[i]!,
      Math.floor(u.hp * (0.55 + r() * 0.45)),
      0,
      Math.floor(r() * 90),
      turns(u.id),
      u.rosterId,
    ),
  );
  const bossHp = 3_000_000_000;
  const boss = unit(
    BOSS.id,
    BOSS.typeId,
    BOSS.name,
    1,
    { Health: bossHp, Attack: 9_000, Defence: 1_600, Speed: 190 },
    heroOf(22290).kit,
    [
      effect(11, "Decrease DEF", "StatusReduceDefence", false, 2),
      effect(12, "Weaken", "IncreaseDamageTaken", false, 2),
      effect(13, "Decrease ATK", "StatusReduceAttack", false, 1),
      effect(14, "Poison", "ContinuousDamage", false, 2),
      effect(14, "Poison", "ContinuousDamage", false, 2),
      effect(14, "Poison", "ContinuousDamage", false, 1),
      effect(15, "Decrease SPD", "StatusReduceSpeed", false, 1),
    ],
    bossHp - taken,
    taken,
    42,
    bossTurn,
  );
  // What the skills keep count of, and the DEF the boss has lost this round:
  // two counters of ours (one due), and Cruelty's share beside the A1 of ours
  // that destroys DEF too. The raw numbers ride along as the game holds them.
  const counter = (u: (typeof ours)[number], k: number, value: number, limit: number) => ({
    skill_type_id: u.skills[k]!.type_id,
    value,
    limit,
    fires: limit === 9,
  });
  ours.forEach((u) => Object.assign(u, { counters: {}, skill_counters: [], destroyed_stats: {} }));
  Object.assign(ours[2]!, { counters: { 1: 4 }, skill_counters: [counter(ours[2]!, 2, 4, 9)] });
  Object.assign(ours[0]!, {
    blessing_id: 1202,
    skills: [
      ...ours[0]!.skills,
      { ...ours[0]!.skills[0]!, type_id: 600040, name: null, cooldown: 0, max_cooldown: 0 },
    ],
    counters: { 2: 10 },
    skill_counters: [counter(ours[0]!, 1, 10, 10)],
  });
  Object.assign(boss, {
    base_stats: { Defence: 2_000 },
    counters: {},
    skill_counters: [],
    destroyed_stats: { Defence: 400 },
    lost_stats: [
      {
        stat: "Defence",
        points: 400,
        percent: 20,
        sources: [
          { owner_id: 0, id: 1, skill_type_id: 600040, limit: 0.2, flat: false },
          {
            owner_id: 0,
            id: 4,
            skill_type_id: ours[3]!.skills[0]!.type_id,
            limit: 0.3,
            flat: false,
          },
        ],
      },
    ],
  });
  ours.forEach((u) => Object.assign(u, { lost_stats: [] }));
  const board = {
    in_battle: true,
    current_round: round,
    current_turn: history.length,
    active_hero_id: 3,
    active_hero_owner_id: 0,
    teams: [
      { index: 0, is_player: true, units: ours },
      { index: 1, is_player: false, units: [boss] },
    ],
  };
  const started = Date.now() - 6 * 60_000;
  return {
    battle_state: board,
    battle_trials: [],
    recorder_fights: [
      {
        index: 0,
        started_ms: started,
        turns: history.length,
        moves: history.length,
        opponent: BOSS.name,
      },
    ],
    recorder_timeline: history.map((h, i) => ({
      index: i,
      turn: h.turn,
      tick: i,
      round: h.round,
      unix_ms: started + i * 3_500,
    })),
    recorder_snapshot: board,
    recorder_board: board,
    recorder_history: history,
  };
}

// ---- a farm --------------------------------------------------------------

/** Campaign 12-3 on Brutal, the classic food farm (made-up stage id). */
const FARM_STAGE = 1_123_003;
const FOOD_TYPES = [50, 200, 220, 490, 680, 710, 720, 1040]; // Common champions of the corpus

/** Food on the demo roster: Common champions at ★2 and ★3, made-up ids. */
const FOOD = Array.from({ length: 18 }, (_, i) => ({
  id: 900 + i,
  // The base form (last digit 0): food is never ascended.
  hero: { ...heroOf(FOOD_TYPES[i % FOOD_TYPES.length]!), id: FOOD_TYPES[i % FOOD_TYPES.length]! },
  grade: i < 12 ? 2 : 3,
  level: i < 12 ? 1 + ((i * 7) % 20) : 1 + ((i * 5) % 30),
}));

/** The Farm page's overrides: a farm at 12-3 with Kael and food, two
 *  goals, the stop rules, and one earlier run on the Runs tab. Spread
 *  over the README's boot (its `store_load_family` is replaced). */
export function demoFarm(now = Date.now()) {
  const store = demoStore();
  const kael = demoChampionId(1510);
  const champions = [
    ...store.champions.champions,
    ...FOOD.map((f) => ({
      ...champion({ id: f.id, hero: f.hero }, rng(f.id)),
      grade: f.grade,
      level: f.level,
      rarity: 1,
      ascendLevel: 0,
      empowerLevel: 0,
      artifacts: [],
      skills: [],
    })),
  ];
  const farm = {
    id: "demo-farm",
    place: {
      t: "stageArea",
      area: "Story",
      region: "Region12",
      difficulty: "Brutal",
      stage: 3,
      stageId: FARM_STAGE,
    },
    team: { members: [kael], fill: "food" },
    goals: [
      { kind: "champion", heroId: 914, grade: 4, level: 40 },
      { kind: "stock", grade: 3, count: 6 },
    ],
    superRaid: false,
    way: "auto",
    stop: [
      { kind: "goalsMet" },
      { kind: "lossesInRow", count: 2 },
      { kind: "battles", count: 300 },
    ],
  };
  return {
    store_get: { ...store, champions: { champions } },
    hero_search: [
      ...demoHeroSearch(),
      ...FOOD_TYPES.map((t) => {
        const h = heroOf(t);
        return heroRow(t, h.name, h.faction, h.affinity, "Common", h.role);
      }),
    ],
    leveling_now: levelingNow([{ stageId: FARM_STAGE, heroXp: 3_200, teamSize: 5, energy: 8 }]),
    store_load_family: byArg("family", {
      farms: { farm },
      farmRuns: { list: [] },
      // ★2 feeds the rank-ups; the food sits in the Collection, which the
      // account default would keep.
      foodSettings: {
        byRank: { 2: { use: "rankUp", levelTo: 10 }, 3: { use: "rankUp", levelTo: 20 } },
        never: { collection: false },
      },
      arenaLog: demoArenaLog(now),
      routines: demoRoutines(),
      legLog: demoLegLog(now),
    }),
  };
}
