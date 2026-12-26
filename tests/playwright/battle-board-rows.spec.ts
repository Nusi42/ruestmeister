/**
 * The Battle page's board: our team left, the enemies right, one champion a
 * row, whatever the line-up; the turns beside it in a full-height column.
 */
import masteryTree from "../../docs/reference/data/mastery-tree.json" with { type: "json" };
import { expect, test, type Page } from "./fixtures";
import { demoBattle, demoStore, demoTeams } from "./demo-account";
import { defaultConfigForTest, mockTauri } from "./tauri-mock";

type Unit = Record<string, unknown> & { stats: Record<string, number> };

/** How many effects each champion stands under, of ours and mirrored of
 *  theirs: none, the game's full ten and ten and one of each more. */
const CLASSIC_ARENA = 3019001;
const DRAGONS_LAIR = 2069001;
const EFFECTS = [0, 22, 10, 3, 8];

/** What the acting champion's skills do, as the game answers: each hits every
 *  enemy, and an ally joins in. */
function answers(battle: ReturnType<typeof demoBattle>, count: number) {
  const state = battle.battle_state as unknown as {
    active_hero_id: number;
    teams: { units: Unit[] }[];
  };
  const [ours, theirs] = [state.teams[0]!.units, state.teams[1]!.units];
  const actor = ours.find((u) => u.id === state.active_hero_id)!;
  const delta = (u: Unit, by?: Unit) => ({
    id: u.id,
    ownerId: u.owner_id,
    typeId: u.type_id,
    name: `${String(u.name)} the Undefeated`,
    isPlayer: u.owner_id === 0,
    damage: 17_200,
    heal: 0,
    turnMeter: 0,
    crit: true,
    ...(by && { byOwnerId: by.owner_id, byId: by.id, byTypeId: by.type_id, byName: by.name }),
  });
  const helper = ours.find((u) => u !== actor)!;
  return (actor.skills as { type_id: number }[]).slice(0, count).map((s, i) => {
    const row = {
      index: i,
      turn: 97,
      round: 5,
      actorTypeId: actor.type_id,
      actorName: actor.name,
      actorIsPlayer: true,
      actorId: actor.id,
      actorOwnerId: actor.owner_id,
      actorTurn: 2,
      skillTypeId: s.type_id,
      actorKit: [[s.type_id, `Skill ${i + 1}`]],
      targetName: null,
      targetTypeId: 0,
      skipped: false,
      deltas: [...theirs.map((u) => delta(u)), ...theirs.map((u) => delta(u, helper))],
      applied: [],
      expired: [],
      deaths: [],
    };
    return {
      skillTypeId: s.type_id,
      skillName: `Skill ${i + 1}`,
      bookMultiplier: 1,
      rows: theirs.map(() => row),
      perTarget: theirs.map(() => ({
        skillId: s.type_id,
        min: 17_200,
        max: 17_200,
        partial: false,
        effects: [],
        bookMultiplier: 1,
        affinity: null,
        defShred: 0,
        dmgAmp: 1,
        unmodeled: [],
        exact: true,
        answer: {
          aimed: true,
          lethal: false,
          hpLeft: 1,
          effects: [],
          totalDamage: 17_200,
          helpers: [],
          turnMeter: 0,
          extraTurn: false,
          healed: 0,
        },
      })),
    };
  });
}

/** The fight as its record tells it: every enemy with her build but the last,
 *  whose card is her name alone. */
const digest = (theirs: Unit[]) => ({
  key: "k",
  startedMs: 1,
  turns: 96,
  stageId: 0,
  engineVersion: 1,
  allies: [],
  allyTypeIds: [],
  allyHeroIds: [],
  allyUnitIds: [],
  allyGear: [],
  allySetup: [],
  enemies: theirs.map((u) => u.name),
  enemyTypeIds: theirs.map((u) => u.type_id),
  enemyUnitIds: theirs.map((u) => u.id),
  enemySetup: theirs.map((u, i) =>
    i === theirs.length - 1
      ? null
      : {
          stats: u.stats,
          baseStats: u.stats,
          pureBaseStats: u.stats,
          relic: 1001,
          blessing: 1101,
          level: 60,
          grade: 6,
          blessingGrade: 6,
          empower: 0,
          granted: [],
          pieces: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => ({
            slot,
            set: 4,
            rank: 6,
            rarity: 5,
            ascend: 0,
          })),
          masteries: [],
        },
  ),
  hasBoss: false,
  skillsCast: [],
  effectsSeen: [],
  victory: null,
});

/** All a champion can learn, Warmaster on top. `COOLING` has a cooldown. */
const COOLING = 500233;
const MASTERIES = [
  500113, 500122, 500124, 500132, 500134, 500144, 500153, 500161, 500213, 500224, 500233, 500234,
  500243, 500254, 500252,
];

async function open(
  page: Page,
  ours: number,
  theirs: number,
  // `loaded`: the longest numbers, `EFFECTS`, 17 granted skills, the enemies'
  // `kit` as active and passive skills. `arena`: the
  // battle stands in Classic Arena, where an opponent shows no stats.
  // `exact`: the game's own answer for that many skills of who is to act.
  {
    loaded = false,
    arena = false,
    lang = "en-US",
    kit = [4, 2],
    exact = 0,
    masterySkills = false,
    helper = false,
    masteries = MASTERIES,
  } = {},
) {
  const battle = demoBattle();
  const teams = battle.battle_state.teams as unknown as { units: Unit[] }[];
  const five = teams[0]!.units;
  const field = (n: number, extra: (i: number) => Record<string, unknown>) =>
    Array.from({ length: n }, (_, i) => ({ ...five[i % five.length]!, ...extra(i) }));
  teams[0]!.units = field(ours, (i) => ({ id: i + 1, slot: i + 1 }));
  teams[1]!.units = field(theirs, (i) => ({
    id: 20 + i,
    slot: 20 + i,
    owner_id: 1,
    inventory_hero_id: undefined,
    // Our counters name our skills: an enemy keeps none of them.
    skill_counters: [],
  }));
  if (loaded) {
    const effects = teams.flatMap((side) => side.units.flatMap((u) => u.effects as object[]));
    const under = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        ...effects[i % effects.length],
        producer_id: 100 + i,
      }));
    const skill = (u: Unit) => (u.skills as object[])[0];
    const granted = (u: Unit) =>
      Array.from({ length: 17 }, (_, k) => ({
        ...skill(u),
        type_id: 5_000_001 + k,
        name: `Granted ${k}`,
      }));
    teams[0]!.units.forEach((u, i) => {
      u.effects = under(EFFECTS[i]!);
      u.damage_taken = 14_200_000;
      u.stats = {
        ...u.stats,
        Attack: 12_839,
        Defence: 17_936,
        CriticalChance: 1.15,
        CriticalDamage: 2.85,
      };
      u.skills = [...(u.skills as object[]), ...granted(u)];
    });
    teams[1]!.units.forEach((u, i) => {
      u.effects = under(EFFECTS[EFFECTS.length - 1 - i]!);
      u.hp = 2_980_000_000;
      u.damage_taken = 14_200_000;
      u.stats = { ...u.stats, Health: 3e9, CriticalChance: -0.15, CriticalDamage: 2.85 };
      const own = Array.from({ length: kit[0]! + kit[1]! }, (_, k) => ({
        ...skill(u),
        type_id: 900_001 + k,
        name: k < kit[0]! ? `Skill ${k}` : `Passive ${k} [P]`,
      }));
      u.kit_skill_ids = own.map((s) => s.type_id);
      u.skills = [...own, ...granted(u)];
    });
  }
  // Two gemstones: one unnamed, one with the game's working title.
  const gems = (u: Unit) =>
    ["Skill 4000013 name", "Stone Skill Rare 4000010"].map((name) => ({
      ...(u.skills as object[])[0],
      type_id: Number(/\d{7}/.exec(name)![0]),
      name,
      cooldown: 0,
      max_cooldown: 0,
    }));
  if (masterySkills) {
    // An enemy with no setup and no relic icon: her gemstones stay on the card.
    const bare = teams[1]!.units[0]!;
    Object.assign(bare, {
      type_id: 26_240,
      relic_type: 0,
      blessing_id: 1101,
      skills: [...(bare.skills as object[]), ...gems(bare)],
    });
    for (const u of teams[0]!.units)
      u.skills = [
        ...(u.skills as object[]),
        ...gems(u),
        // Her blessing's and her relic's: their icons in the name row say them.
        ...[600_010, 3_000_000].map((type_id) => ({
          ...(u.skills as object[])[0],
          type_id,
          name: `Worn ${type_id}`,
          cooldown: 0,
          max_cooldown: 0,
        })),
        // A gemstone with a cooldown: none has one today, a later one may.
        {
          ...(u.skills as object[])[0],
          type_id: 4_000_090,
          name: "Skill 4000090 name",
          cooldown: 0,
          max_cooldown: 2,
        },
        // A relic skill the game leaves unnamed, with a cooldown.
        {
          ...(u.skills as object[])[0],
          type_id: 3_000_038,
          name: "Skill 3000038 name",
          cooldown: 2,
          max_cooldown: 3,
        },
        ...MASTERIES.map((type_id) => ({
          ...(u.skills as object[])[0],
          type_id,
          name: type_id === COOLING ? "Bloodthirst" : `Mastery ${type_id}`,
          cooldown: 0,
          max_cooldown: type_id === COOLING ? 1 : 0,
        })),
      ];
  }
  const passive = { name: "Survival At All Costs [P]", cooldown: 0, targets: null };
  if (helper)
    for (const u of teams[0]!.units) {
      const one = (u.skills as object[])[0]!;
      u.skills = [89801, 89804, 89805].map((type_id) => ({
        ...one,
        type_id,
        name: type_id === 89801 ? "Attack" : passive.name,
      }));
      u.kit_skill_ids = [89801, 89804, 89805];
    }
  // Everybody in full gear, blessed and with a relic: the longest name row.
  const setup = {
    random_seed: 1,
    stage_id: arena ? CLASSIC_ARENA : DRAGONS_LAIR,
    multiplier: 1,
    engine_version: 1,
    warmup_random_count: null,
    builds: [true, false].flatMap((ally) =>
      five.map((u) => ({
        ally,
        type_id: u.type_id,
        inventory_hero_id: 0,
        masteries,
        blessing: 1101,
        ascend_grade: 6,
        relic: { type_id: 1, rank: 5, level: 20 },
        pieces: [1, 1, 4, 4, 7, 7, 47, 48, 49].map((set, i) => ({
          slot: i + 1,
          set,
          rank: 6,
          rarity: 5,
          ascend: 0,
        })),
      })),
    ),
  };
  Object.assign(battle.battle_state, { setup });
  const config = defaultConfigForTest() as { about: object };
  await page.addInitScript((l) => localStorage.setItem("ruestmeister.lang", l), lang);
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        about: { ...config.about, seen_version: "1.2.3" },
      },
      store_get: { ...demoStore(), teams: demoTeams() },
      ...battle,
      ...(helper && {
        skill_texts: {
          89804: { ...passive, description: "Fills this Champion's Turn Meter by 5%." },
          89805: { ...passive, description: "Skill 7000004 description" },
        },
      }),
      ...(exact && {
        shadow_estimates: answers(battle, exact),
        damage_estimates: [],
        fight_archive_digest: digest(teams[1]!.units),
        recorder_fights: battle.recorder_fights.map((f) => ({ ...f, key: "k" })),
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button").nth(1).click();
  await expect(page.locator("[data-side=ours] > *")).toHaveCount(ours + 1);
  await expect(page.locator("[data-side=theirs] > *")).toHaveCount(theirs + 1);
}

/** Each child of a side, its name first and then its cards, as it is laid. */
const boxes = (page: Page, side: "ours" | "theirs") =>
  page.locator(`[data-side=${side}] > *`).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), h: Math.round(r.height) };
    }),
  );

for (const [ours, theirs] of [
  [4, 4],
  [5, 1],
  [5, 5],
  [5, 6],
  [6, 4],
  [5, 9],
] as const)
  test(`${ours} v ${theirs}: row faces row, each team in its own column`, async ({ page }) => {
    await page.setViewportSize({ width: 2012, height: 1162 });
    await open(page, ours, theirs);
    await expect(async () => {
      const left = await boxes(page, "ours");
      const right = await boxes(page, "theirs");
      expect(new Set(left.map((b) => b.x)).size).toBe(1);
      expect(new Set(right.map((b) => b.x)).size).toBe(1);
      expect(right[0]!.x).toBeGreaterThan(left[0]!.x);
      const shared = Math.min(left.length, right.length);
      expect(right.slice(0, shared).map((b) => [b.y, b.h])).toEqual(
        left.slice(0, shared).map((b) => [b.y, b.h]),
      );
    }).toPass();
  });

test("each team scrolls on its own, under its name", async ({ page }) => {
  await page.setViewportSize({ width: 1840, height: 900 });
  await open(page, 5, 9);
  const ours = page.locator("[data-side=ours]");
  const theirs = page.locator("[data-side=theirs]");
  const nameAt = await theirs.locator("> *").first().boundingBox();
  await theirs.hover();
  await page.mouse.wheel(0, 5000);
  await expect(theirs.locator("> *").last()).toBeInViewport({ ratio: 1 });
  expect(await ours.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await theirs.locator("> *").first().boundingBox()).toEqual(nameAt);
  // At its end the wheel goes nowhere else: our team stays put.
  await page.mouse.wheel(0, 5000);
  expect(await ours.evaluate((el) => el.scrollTop)).toBe(0);
  await ours.hover();
  await page.mouse.wheel(0, 5000);
  await expect(ours.locator("> *").last()).toBeInViewport({ ratio: 1 });
});

test("five rows fit, and the turns take the height beside the board", async ({ page }) => {
  await page.setViewportSize({ width: 2012, height: 1162 });
  await open(page, 5, 5);
  const last = page.locator("[data-side=ours] > *").last();
  await expect(last).toBeInViewport({ ratio: 1 });
  const turns = page.getByLabel(/^Turns/).first();
  const box = await turns.boundingBox();
  const card = await last.boundingBox();
  expect(box!.height).toBeGreaterThan(700);
  expect(box!.x).toBeGreaterThan(card!.x + card!.width);
});

for (const width of [1840, 2012])
  test(`at ${width} px no name and no number of a geared card is cut`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, 5, 5);
    await expect(page.locator("[data-side=ours]").getByText(/^Krisk the Ageless/)).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator("[data-side=ours] p, [data-side=ours] span, [data-card-numbers] *")
          .evaluateAll((els) =>
            els
              .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
              .map((el) => el.textContent),
          ),
      )
      .toEqual([]);
  });

// The numbers box: a label over a value, its change beside the value. At the
// widths a card gets on the board (a narrow one, two wide ones) no cell is cut,
// none meets another, and the stats stand four across (two across in a narrow
// box). `SHOTS=<dir>` also writes the first card of each side there.
for (const width of [1280, 1840, 2012])
  test(`at ${width} px the numbers of a card never collide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1162 });
    await open(page, 5, 5, { loaded: true });
    for (const side of ["ours", "theirs"] as const) {
      const card = page.locator(`[data-side=${side}] > *`).nth(1);
      const numbers = card.locator("[data-card-numbers]");
      await expect(numbers).toBeVisible();
      if (process.env.SHOTS)
        await card.screenshot({ path: `${process.env.SHOTS}/${width}-${side}.png` });
      await expect(async () => {
        const seen = await numbers.evaluate((el) => {
          const cells = [...el.children].map((c) => c.getBoundingClientRect());
          const box = el.getBoundingClientRect();
          return {
            cells: cells.length,
            width: Math.round(box.width),
            across: new Set(cells.filter((r) => r.top < cells[0]!.top + 1).map((r) => r.left)).size,
            overlaps: cells.filter((a, i) =>
              cells.some(
                (b, j) =>
                  j > i &&
                  a.left < b.right - 0.5 &&
                  b.left < a.right - 0.5 &&
                  a.top < b.bottom - 0.5 &&
                  b.top < a.bottom - 0.5,
              ),
            ).length,
            outside: cells.filter((r) => r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5)
              .length,
            cut: [...el.querySelectorAll("*")]
              .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)
              .map((e) => e.textContent),
          };
        });
        expect(seen.cells).toBe(11);
        expect(seen.overlaps).toBe(0);
        expect(seen.outside).toBe(0);
        expect(seen.cut).toEqual([]);
        // The totals take the row's three thirds; the stats four across where
        // the box has 230 px, else two.
        const rows = await numbers.evaluate(
          (el) =>
            new Set([...el.children].map((c) => Math.round(c.getBoundingClientRect().top))).size,
        );
        expect(rows).toBe(seen.width < 230 ? 5 : 3);
      }).toPass();
    }
  });

for (const lang of ["en-US", "de-DE"])
  for (const width of [1840, 2012])
    for (const arena of [false, true])
      test(`${lang}, ${width} px, ${arena ? "Classic Arena" : "PvE"}: 22 effects keep the card's height and cut nothing`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 1162 });
        await open(page, 5, 5, { loaded: true, arena, lang });
        await expect(async () => {
          const seen = await page
            .locator("[data-side] > *:not(:first-child)")
            .evaluateAll((cards) =>
              cards.map((card) => {
                const box = card.getBoundingClientRect();
                const icons = [...card.children[2]!.children].map((e) => e.getBoundingClientRect());
                const inner = [...card.children].flatMap((row) => [...row.children]);
                return {
                  height: Math.round(box.height),
                  effects: icons.length,
                  lines: new Set(icons.map((r) => Math.round(r.top))).size,
                  outside: inner.filter((e) => e.getBoundingClientRect().right > box.right).length,
                  numbers: card.querySelector("[data-card-numbers]")!.children.length,
                  cut: [...card.querySelectorAll("[data-card-numbers] *")]
                    .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)
                    .map((e) => e.textContent),
                };
              }),
            );
          expect(seen.map((c) => c.effects)).toEqual([...EFFECTS, ...[...EFFECTS].reverse()]);
          expect(new Set(seen.map((c) => c.height)).size).toBe(1);
          expect(Math.max(...seen.map((c) => c.lines))).toBe(1);
          expect(seen.flatMap((c) => c.cut)).toEqual([]);
          expect(seen.reduce((n, c) => n + c.outside, 0)).toBe(0);
          // An enemy has as many numbers as ours; in an arena the totals alone.
          expect(seen[5]!.numbers).toBe(arena ? 3 : seen[0]!.numbers);
        }).toPass();
      });

// A kit is drawn whole: its tiles stepped like the effects, a full line
// overlapping a little before a boss's long kit takes more lines. What she
// was granted (masteries, relic, blessing) keeps its own line under it.
for (const [active, passive, lines] of [
  [4, 2, 1],
  [8, 4, 2],
  [12, 15, 3],
] as const)
  test(`a kit of ${active} active and ${passive} passive skills shows every one`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 2012, height: 1162 });
    await open(page, 5, 1, { loaded: true, kit: [active, passive] });
    const card = page.locator("[data-side=theirs] > *").nth(1);
    await expect(card.locator("[data-card-kit] > *")).toHaveCount(active + passive);
    await expect(card.locator("[data-card-granted] > *")).toHaveCount(17);
    await expect(async () => {
      const seen = await card.evaluate((el) => {
        const rects = (of: string) =>
          [...el.querySelectorAll(`[data-card-${of}] > *`)].map((e) => e.getBoundingClientRect());
        const kit = rects("kit");
        return {
          lines: new Set(kit.map((r) => Math.round(r.top))).size,
          kitRight: Math.max(...kit.map((r) => r.right)),
          kitBottom: Math.max(...kit.map((r) => r.bottom)),
          grantedTop: Math.min(...rects("granted").map((r) => r.top)),
          grantedBottom: Math.max(...rects("granted").map((r) => r.bottom)),
          numbersLeft: el.querySelector("[data-card-numbers]")!.getBoundingClientRect().left,
          bottom: el.getBoundingClientRect().bottom,
        };
      });
      expect(seen.lines).toBe(lines);
      expect(seen.kitRight).toBeLessThanOrEqual(seen.numbersLeft);
      expect(seen.kitBottom).toBeLessThanOrEqual(seen.grantedTop);
      expect(seen.grantedBottom).toBeLessThanOrEqual(seen.bottom);
    }).toPass();
  });

test("relic, blessing and masteries are icons in the name row, a cooldown stays on the card", async ({
  page,
}) => {
  // A laptop's window: the hover of a full set stays inside it.
  await page.setViewportSize({ width: 1840, height: 800 });
  await open(page, 5, 5, { masterySkills: true });
  const card = page.locator("[data-side=ours] > *").nth(1);
  const granted = card.locator("[data-card-granted] > *");
  await expect(granted).toHaveCount(3);
  const plate = page.getByRole("tooltip");
  await granted.first().hover();
  await expect(plate.getByText("Void Slayer", { exact: true })).toBeVisible();
  await granted.nth(1).hover();
  await expect(plate.getByText("Infernal Polytope", { exact: true })).toBeVisible();
  await expect(plate.getByText(/^Fully resets the cooldowns/)).toBeVisible();
  await granted.last().hover();
  await expect(plate.getByText("Bloodthirst", { exact: true })).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(plate).toHaveCount(0);

  // The gemstones are in the relic's hover, by their names in the game.
  await card.getByRole("img", { name: "Unholy Grail", exact: true }).hover();
  for (const name of ["Unbroken Strength", "Embellished Shield", "Void Slayer"])
    await expect(plate.getByText(name, { exact: true })).toBeVisible();
  await expect(plate.getByText(/buffs placed on the wearer are 10% stronger/)).toBeVisible();
  await expect(plate.getByText(/Stone Skill/)).toHaveCount(0);
  // The relic and its gemstones stand side by side.
  const levels = (await plate.getByText("Relic level", { exact: true }).boundingBox())!;
  const stones = (await plate.getByText("Unbroken Strength", { exact: true }).boundingBox())!;
  expect(stones.x).toBeGreaterThan(levels.x + levels.width);
  await page.mouse.move(5, 5);
  await expect(plate).toHaveCount(0);
  const enemy = page.locator("[data-side=theirs] > *").nth(1);
  // Her blessing's rank is not known: no rank is marked, none dimmed as ahead.
  await enemy.getByRole("img", { name: "Ward of the Fallen", exact: true }).hover();
  await expect(plate.getByText(/^Starts Round with 1/)).toHaveCSS("opacity", "1");
  await page.mouse.move(5, 5);
  await expect(plate).toHaveCount(0);
  const bare = enemy.locator("[data-card-granted] > *");
  await expect(bare).toHaveCount(2);
  await bare.last().hover();
  await expect(plate.getByText("Embellished Shield", { exact: true })).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(plate).toHaveCount(0);

  const top = card.getByRole("img", { name: "Warmaster", exact: true });
  const left = async (name: string) =>
    (await card.getByRole("img", { name, exact: true }).first().boundingBox())!.x;
  expect(await left("Unholy Grail")).toBeLessThan(await left("Ward of the Fallen"));
  expect(await left("Ward of the Fallen")).toBeLessThan((await top.boundingBox())!.x);
  await top.hover();
  await expect(plate.getByText(/^Has a 60% chance of inflicting bonus damage/)).toBeVisible();
  // Her trees under it, icons alone, and how many she has learned.
  await expect(plate.getByText("Attack", { exact: true })).toBeVisible();
  await expect(plate.getByText("15 of 15 learned")).toBeVisible();
  await expect(plate.getByText("Deadly Precision", { exact: true })).toHaveCount(0);
  // Grown to its full size (`Grow` starts smaller).
  await expect(plate.locator("> *").first()).toHaveCSS("opacity", "1");
  const box = (await plate.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(800);
  expect(await plate.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The trees wear the art the app ships: no running game is asked. Each
  // file is awaited until it loads or fails, not polled against the clock:
  // dozens of them queue for the browser's six connections to the one test
  // server, and on a loaded machine that queue outlasts a poll.
  const icons = plate.locator("img");
  await expect(icons).toHaveCount(masteryTree.masteries.length);
  const broken = await icons.evaluateAll((els) =>
    Promise.all(
      els.map((e) =>
        (e as HTMLImageElement).decode().then(
          () => null,
          () => (e as HTMLImageElement).src,
        ),
      ),
    ),
  );
  expect(broken.filter(Boolean)).toEqual([]);
});

test("a partly learned build wears the half circle on the card, with the same hover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1840, height: 800 });
  await open(page, 5, 5, { masterySkills: true, masteries: [500113, 500122, 500124] });
  const card = page.locator("[data-side=ours] > *").nth(1);
  await expect(card.getByRole("img", { name: "Warmaster", exact: true })).toHaveCount(0);
  const plate = page.getByRole("tooltip");
  await card.getByLabel("Partial masteries").hover();
  await expect(plate.getByText("Attack", { exact: true })).toBeVisible();
  await expect(plate.getByText("3 of 15 learned")).toBeVisible();
  await expect(plate.getByText("Deadly Precision", { exact: true })).toHaveCount(0);
});

test("a hidden helper skill is not drawn beside the passive it is named for", async ({ page }) => {
  await page.setViewportSize({ width: 2012, height: 1162 });
  await open(page, 5, 5, { helper: true });
  const card = page.locator("[data-side=ours] > *").nth(1);
  const kit = card.locator("[data-card-kit] > *");
  // Teox: one active, his passive, its helper. The helper goes with its text.
  await expect(kit).toHaveCount(2);
  await kit.last().hover();
  await expect(page.getByRole("tooltip").getByText(/^Fills this Champion's/)).toBeVisible();
});

// The what-if list stands over the champion card while the window holds both,
// and beside it where it does not: a hover cannot be scrolled. Over a card
// that is a name alone it keeps its width.
for (const [height, beside] of [
  [1300, false],
  [800, true],
] as const)
  test(`at ${height} px the enemy's hover is whole, ${beside ? "side by side" : "stacked"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1840, height });
    await open(page, 4, 4, { exact: 3 });
    for (const row of [1, 4]) {
      await page.locator("[data-side=theirs] > *").nth(row).getByRole("img").first().hover();
      const list = page.getByRole("tooltip").locator("[data-incoming]");
      await expect(list.getByText(/^A3 · /)).toBeVisible();
      await expect(async () => {
        const words = (await list.boundingBox())!;
        const card = (await page.getByRole("tooltip").locator("[data-face-card]").boundingBox())!;
        if (row === 1) {
          expect(card.height).toBeGreaterThan(250);
          expect(card.x >= words.x + words.width).toBe(beside);
          expect(card.y >= words.y + words.height).toBe(!beside);
        }
        expect(words.width).toBeGreaterThan(270);
        for (const b of [words, card]) {
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.y + b.height).toBeLessThanOrEqual(height);
          expect(b.x + b.width).toBeLessThanOrEqual(1840);
        }
      }).toPass();
      await page.mouse.move(5, 5);
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    }
  });
