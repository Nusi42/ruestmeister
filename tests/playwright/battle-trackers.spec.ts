/**
 * The champion card's counters, destroyed stats and full effect rows: drawn
 * where they belong, in room that is kept, and not at all on a board that
 * did not read them.
 */
import { expect, test, type Page } from "./fixtures";
import { demoBattle, demoStore, demoTeams } from "./demo-account";
import { defaultConfigForTest, mockTauri } from "./tauri-mock";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a mock unit is loose JSON, shaped here field by field
type Unit = Record<string, any>;

/** Six a side: 22 effects, a kit of 8 active and 4 passive skills with five
 *  granted ones on cooldown, two counters on one passive, five stats
 *  destroyed on the first enemy. Our first one also carries the game's hidden
 *  helper of that passive (its count already on the passive, as the backend
 *  puts it) and MAX HP her counters raised. `old` = a recording without the
 *  fields. */
function board(old = false) {
  const battle = demoBattle();
  const teams = battle.battle_state.teams as unknown as { units: Unit[] }[];
  const five = teams[0]!.units;
  const boss = teams[1]!.units[0]!;
  const effects = [...five.flatMap((u) => u.effects), ...boss.effects];
  const pool = [...new Set([...five, boss].flatMap((u) => u.skills.map((s: Unit) => s.type_id)))];
  const make = (i: number, enemy: boolean) => {
    const u = structuredClone({ ...five[i % 5]!, id: (enemy ? 20 : 1) + i, slot: i + 1 });
    if (enemy) Object.assign(u, { owner_id: 1, inventory_hero_id: undefined });
    const kit = Array.from({ length: 12 }, (_, k) => ({
      ...u.skills[0],
      type_id: pool[k % pool.length],
      name: k < 8 ? `Skill ${k + 1}` : `Passive ${k} [P]`,
      cooldown: k < 8 ? k % 4 : 0,
      max_cooldown: k < 8 ? 4 : 0,
    }));
    const granted = [3_000_038, 3_000_039, 600_010, 500_233, 4_000_090].map((type_id) => ({
      ...u.skills[0],
      type_id,
      name: `Skill ${type_id} name`,
      cooldown: 1,
      max_cooldown: 3,
    }));
    // The hidden helper that keeps the passive's count: unnamed, no cooldown.
    const helper = { ...u.skills[0], type_id: 105_105, name: "Skill 105105 name", cooldown: 0 };
    u.skills = [...kit, ...granted, ...(i === 0 && !enemy ? [{ ...helper, max_cooldown: 0 }] : [])];
    u.kit_skill_ids = kit.map((s) => s.type_id);
    u.effects = Array.from({ length: 22 }, (_, k) => ({
      ...effects[k % effects.length],
      producer_id: 100 + k,
    }));
    u.base_stats = {
      Health: 60_000,
      Defence: 3_000,
      Attack: 3_000,
      Speed: 100,
      Resistance: 50,
      Accuracy: 50,
    };
    if (old) {
      for (const k of [
        "counters",
        "skill_counters",
        "destroyed_stats",
        "lost_stats",
        "grown_stats",
      ])
        delete u[k];
      return u;
    }
    const passive = kit[11]!.type_id;
    u.skill_counters =
      i === 0
        ? [
            { skill_type_id: kit[0]!.type_id, value: 8, limit: 9, fires: true },
            { skill_type_id: passive, value: 3, limit: 20, fires: false },
            { skill_type_id: passive, value: 12, limit: 40, fires: false },
          ]
        : [];
    const lost = (stat: string) => ({
      stat,
      points: u.base_stats[stat] / 10,
      percent: 10,
      sources: [
        { owner_id: 0, id: 1, skill_type_id: 600_040, limit: 0.4, flat: false },
        { owner_id: 0, id: 1, skill_type_id: kit[0]!.type_id, limit: 30, flat: true },
      ],
    });
    u.lost_stats =
      enemy && i === 0 ? ["Attack", "Defence", "Speed", "Resistance", "Accuracy"].map(lost) : [];
    u.grown_stats =
      i === 0 && !enemy
        ? [
            {
              stat: "Health",
              points: 6_000,
              percent: 10,
              sources: [
                { skill_type_id: passive, value: 2, limit: 20, per: 0.05, ceiling: 1, flat: false },
                {
                  skill_type_id: 4_000_025,
                  value: 0,
                  limit: 10,
                  per: 0.01,
                  ceiling: 0.1,
                  flat: false,
                },
              ],
            },
          ]
        : [];
    return u;
  };
  teams[0]!.units = Array.from({ length: 6 }, (_, i) => make(i, false));
  teams[1]!.units = Array.from({ length: 6 }, (_, i) => make(i, true));
  Object.assign(teams[0]!.units[0]!, { blessing_id: 1202 });
  return battle;
}

async function open(page: Page, width: number, old = false, overrides: object = {}) {
  await page.setViewportSize({ width, height: 1100 });
  const config = defaultConfigForTest() as { about: object };
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        about: { ...config.about, seen_version: "1.2.3" },
      },
      store_get: { ...demoStore(), teams: demoTeams() },
      ...board(old),
      ...overrides,
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button").nth(1).click();
  await expect(page.locator("[data-side=theirs] > *")).toHaveCount(7);
}

const cards = (page: Page) => page.locator("[data-side] > *:not(:first-child)");

for (const width of [1000, 1600, 2012])
  test(`at ${width} px the worst board keeps one line of effects${width > 1000 ? " and faces row to row" : ""}`, async ({
    page,
  }) => {
    await open(page, width);
    await expect(async () => {
      const seen = await cards(page).evaluateAll((all) =>
        all.map((card) => {
          const row = card.children[2]!;
          const icons = [...row.children].map((e) => e.getBoundingClientRect());
          const more = row.querySelector("[data-card-more]");
          const box = card.getBoundingClientRect();
          return {
            lines: new Set(icons.map((r) => Math.round(r.top + r.height / 2))).size,
            shown: icons.length - (more ? 1 : 0),
            more: more ? Number(more.textContent!.slice(1)) : 0,
            inside: icons.every((r) => r.right <= box.right),
            top: Math.round(box.top),
            h: Math.round(box.height),
          };
        }),
      );
      for (const c of seen) {
        expect(c.lines).toBe(1);
        expect(c.shown + c.more).toBe(22);
        expect(c.inside).toBe(true);
      }
      // Row faces row on the wide board: six cards a side, one height each
      // pair. A narrow one stacks each side on its own.
      if (width > 1000)
        for (let i = 0; i < 6; i++)
          expect([seen[6 + i]!.top, seen[6 + i]!.h]).toEqual([seen[i]!.top, seen[i]!.h]);
    }).toPass();
    const more = page.locator("[data-card-more]");
    if (width === 1000) {
      await more.first().hover();
      await expect(
        page
          .getByRole("tooltip")
          .last()
          .getByText(/more effects$/),
      ).toBeVisible();
    } else await expect(more).toHaveCount(0);
  });

test("a counter stands on its skill, a destroyed stat beside its value", async ({ page }) => {
  await open(page, 1600);
  const ours = cards(page).first();
  const plates = ours.locator("[data-card-kit] [data-card-counter] > *");
  await expect(plates).toHaveText(["8/9", "3/20", "12/40"]);
  // Due: the next count acts. Not by colour alone: filled.
  const fill = await plates.evaluateAll((els) =>
    els.map((e) => getComputedStyle(e).backgroundColor),
  );
  expect(fill[0]).not.toBe(fill[1]);
  await ours.locator("[data-card-kit] > *").first().hover();
  await expect(
    page
      .getByRole("tooltip")
      .last()
      .getByText(/^Counter: 8 of 9\./),
  ).toBeVisible();
  await page.mouse.move(5, 5);

  const enemy = page.locator("[data-side=theirs] > *").nth(1);
  const lost = enemy.locator("[data-card-lost]");
  await expect(lost).toHaveText(Array(5).fill("−10%"));
  await lost.nth(1).hover();
  const plate = page.getByRole("tooltip").last();
  await expect(plate.getByText(/^10% of the base DEF \(3000\) is destroyed/)).toBeVisible();
  // One row per source: the blessing has no kit slot and a share limit; the
  // champion's own skill names its slot, and a flat limit names its stat.
  await expect(plate.getByText("Cruelty", { exact: true })).toBeVisible();
  await expect(plate.getByText("Up to 40%", { exact: true })).toBeVisible();
  await expect(plate.getByText("A1", { exact: true })).toBeVisible();
  await expect(plate.getByText(/^(A\d|P)$/)).toHaveCount(1);
  await expect(plate.getByText("Up to 30 DEF", { exact: true })).toBeVisible();
  // The Decrease debuff it is not, named as the game names it, in the debuff colour.
  await expect(plate.getByText(/^Decrease DEF/)).toBeVisible();
  // Nothing in the cell is cut.
  const cut = await enemy
    .locator("[data-card-numbers] *")
    .evaluateAll(
      (els) => els.filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).length,
    );
  expect(cut).toBe(0);
});

/** The board whose first champion's count is kept by the hidden helper alone. */
function hiddenCount() {
  const over = board(false) as { battle_state: { teams: { units: Record<string, unknown>[] }[] } };
  over.battle_state.teams[0]!.units[0]!.skill_counters = [
    { skill_type_id: 105_105, value: 1, limit: 5, fires: false },
  ];
  return over;
}
const HELPER = { name: "Skill 105105 name", description: "Skill 7000004 description" };

test("a hidden helper's counter stands on the skill it counts for", async ({ page }) => {
  const over = hiddenCount();
  const kit = over.battle_state.teams[0]!.units[0]!.kit_skill_ids as number[];
  const text = { ...HELPER, cooldown: 0, targets: null, countsFor: kit[2] };
  await open(page, 1600, false, { ...over, skill_texts: { 105105: text } });
  const ours = cards(page).first();
  await expect(ours.locator("[data-card-kit] [data-card-counter] > *")).toHaveText(["1/5"]);
  await expect(ours.locator("[data-card-granted] [data-card-counter]")).toHaveCount(0);
});

test("a mastery's and a set's skill wear their own pictures", async ({ page }) => {
  const over = hiddenCount();
  const first = over.battle_state.teams[0]!.units[0]! as {
    skills: Unit[];
    skill_counters: unknown[];
  };
  first.skill_counters = [];
  const like = (type_id: number, name: string) => ({ ...first.skills[0], type_id, name });
  first.skills.push(like(500_143, "Cycle of Violence"), like(100_042, "Set skill: Zeal"));
  await open(page, 1600, false, over);
  const row = cards(page).first().locator("[data-card-granted]");
  await expect(row.getByText("•")).toHaveCount(0);
  await row.locator("> *").last().hover();
  await expect(page.getByRole("tooltip").last()).toContainText("Zeal");
  await expect(page.getByRole("tooltip").last()).toContainText("Gear set");
});

test("one tied to no skill wears its champion's face, never a number", async ({ page }) => {
  const text = { ...HELPER, cooldown: 0, targets: null };
  await open(page, 1600, false, { ...hiddenCount(), skill_texts: { 105105: text } });
  const tile = cards(page).first().locator("[data-card-granted] > *:has([data-card-counter])");
  await expect(tile).toHaveCount(1);
  await expect(tile.locator("img")).toHaveCount(1);
  await tile.hover();
  const plate = page.getByRole("tooltip").last();
  await expect(plate).toContainText("Hidden counter");
  await expect(plate).not.toContainText("105105");
});

test("a board that did not read them draws no counters and no destroyed stats", async ({
  page,
}) => {
  await open(page, 1600, true);
  await expect(page.locator("[data-card-counter]")).toHaveCount(0);
  await expect(page.locator("[data-card-lost]")).toHaveCount(0);
  await expect(page.locator("[data-card-grown]")).toHaveCount(0);
});

test("a hidden helper's count stands on its passive, a raised stat beside its value", async ({
  page,
}) => {
  await open(page, 1600);
  const ours = cards(page).first();
  // The helper has no tile of its own: the three granted skills the card
  // draws without it (the blessing's and the set's sit elsewhere), no more.
  await expect(ours.locator("[data-card-granted] > *")).toHaveCount(3);
  await expect(ours.locator("[data-card-kit] [data-card-counter] > *")).toHaveText([
    "8/9",
    "3/20",
    "12/40",
  ]);
  const grown = ours.locator("[data-card-grown]");
  await expect(grown).toHaveText(["+10%"]);
  await grown.hover();
  const plate = page.getByRole("tooltip").last();
  await expect(plate.getByText(/^10% of the base HP \(60.0k\) is added/)).toBeVisible();
  // One row per source: the passive by its slot, the gemstone by its name,
  // each with its count of its limit and the most it adds.
  await expect(plate.getByText(/^(A\d|P\d?)$/)).toHaveCount(1);
  await expect(plate.getByText("2 of 20", { exact: true })).toBeVisible();
  await expect(plate.getByText("Up to 100%", { exact: true })).toBeVisible();
  await expect(plate.getByText("Energy Expansion", { exact: true })).toBeVisible();
  await expect(plate.getByText("0 of 10", { exact: true })).toBeVisible();
  await expect(plate.getByText("Up to 10%", { exact: true })).toBeVisible();
});

// An enemy whose stats are known: value and loss share the stat's cell, the
// loss to the right of the value on the value's line, whatever the width.
for (const width of [1050, 1100, 1300, 1600, 2012])
  test(`at ${width} px a known stat and its loss are both whole`, async ({ page }) => {
    await open(page, width);
    const numbers = page.locator("[data-side=theirs] > *").nth(1).locator("[data-card-numbers]");
    await expect(numbers.locator("[data-card-lost]")).toHaveText(Array(5).fill("−10%"));
    await expect
      .poll(() =>
        numbers.evaluate((el) => ({
          cut: [...el.querySelectorAll("*")]
            .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.textContent),
          out: [...el.querySelectorAll("[data-card-lost]")].filter(
            (m) =>
              m.getBoundingClientRect().right >
              m.parentElement!.getBoundingClientRect().right + 0.5,
          ).length,
          // Each loss stands right of its value, on its line, never alone.
          bare: [...el.querySelectorAll("[data-card-lost]")].filter((m) => {
            const value = m.parentElement!.previousElementSibling!;
            const [a, b] = [m.getBoundingClientRect(), value.getBoundingClientRect()];
            return !value.textContent || a.left < b.right - 0.5 || Math.abs(a.top - b.top) > 8;
          }).length,
        })),
      )
      .toEqual({ cut: [], out: 0, bare: 0 });
  });
