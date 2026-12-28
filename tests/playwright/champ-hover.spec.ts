/**
 * The champion summary hover (identity + worn gear + captured totals) is ONE
 * surface across views: the grid's portraits had it,
 * the list rows now anchor the same card on the identity cell — a champion
 * reads the same wherever you hover one.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { champCell } from "./roster";

test("hovering a list row shows the champion summary card", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // Table view is the shipped default. Hover the identity cell.
  await champCell(page, "Kael").hover();

  // The summary card's own content: its identity line (level · faction),
  // which the row itself never carries.
  await expect(page.getByText("Lv 60 · Dark Elves")).toBeVisible();
  // No capture: the stat column stays empty rather than saying so — the
  // card has its gear and identity to show.
  await expect(page.getByText("no stats yet")).toHaveCount(0);
});

// ONE mastery mark and ONE hover wherever a champion's identity icons show
// (the Champions table's column, the Optimizer's card, the battle card): her
// capstone's icon on a full build, a half circle on a partial one, and in both
// the same hover — the top mastery, her three trees, how many she learned.
/** A full build, 15 masteries, Warmaster (500161) the capstone. */
const FULL_BUILD = [
  500113, 500122, 500124, 500132, 500134, 500144, 500153, 500161, 500213, 500224, 500233, 500234,
  500243, 500254, 500252,
];

const row = (id: number, typeId: number) => ({
  id,
  typeId,
  level: 60,
  grade: 6,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  artifacts: {},
  doubleAscend: { grade: 2, blessingId: 1101 },
  relic: { id: 700 + id, typeId: 1, rank: "Rank4", level: 12 },
});

const hero = (id: number, name: string) => ({
  id,
  name,
  shortName: name,
  affinity: "magic",
  faction: "DarkElves",
  rarity: "rare",
});

test("the Champions table's mastery mark is the capstone or the half circle, one hover", async ({
  page,
}) => {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        champions: { champions: [row(70, 1006), row(71, 1001), row(72, 1022)] },
        bonuses: {
          heroes: {
            "70": { masteryIds: FULL_BUILD, masteries: {} },
            "71": { masteryIds: [500113, 500122], masteries: {} },
          },
        },
      },
      hero_search: [hero(1006, "Sigmund"), hero(1001, "Kael"), hero(1022, "Athel")],
      // Athel's relic (772) holds two gemstones, one slot empty.
      relic_inventory: {
        relics: [
          {
            id: 772,
            typeId: 1,
            rank: 4,
            level: 12,
            equipped: true,
            sockets: [
              { shape: "Triangle", stoneId: 901 },
              { shape: "Diamond", stoneId: null },
              { shape: "Diamond", stoneId: 902 },
            ],
          },
        ],
        stones: [
          { id: 901, typeId: 1, equipped: true },
          { id: 902, typeId: 5, equipped: true },
        ],
        basalt: [0, 0, 0, 0, 0],
        starstones: 0,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  const tip = page.getByRole("tooltip");
  const cell = (name: string) => page.getByRole("row").filter({ hasText: name });

  // Full: the capstone's icon alone; the hover has its effect, the trees by
  // their names (no node's own name) and how many are learned.
  await expect(cell("Sigmund").getByLabel("Partial masteries")).toHaveCount(0);
  await cell("Sigmund").getByRole("img", { name: "Warmaster", exact: true }).hover();
  await expect(tip.getByText(/^Has a 60% chance of inflicting bonus damage/)).toBeVisible();
  await expect(tip.getByText("Attack", { exact: true })).toBeVisible();
  await expect(tip.getByText("Deadly Precision", { exact: true })).toHaveCount(0);
  await expect(tip.getByText("15 of 15 learned")).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);

  // Partial: the half circle, and the same hover without a top mastery.
  await expect(cell("Kael").getByRole("img", { name: "Warmaster", exact: true })).toHaveCount(0);
  await cell("Kael").getByLabel("Partial masteries").hover();
  await expect(tip.getByText("Attack", { exact: true })).toBeVisible();
  await expect(tip.getByText("2 of 15 learned")).toBeVisible();
  await expect(tip.getByText(/chance of inflicting bonus damage/)).toHaveCount(0);
  await page.mouse.move(5, 5);

  // None: no mark. The relic and the blessing keep their own hovers.
  await expect(cell("Athel").getByLabel("Partial masteries")).toHaveCount(0);
  // The portrait's corner carries them too: the table's own column is the last.
  // Both relic hovers, the portrait's and the column's, list its gemstones.
  for (const at of [0, 1]) {
    await cell("Athel").getByRole("img", { name: "Unholy Grail", exact: true }).nth(at).hover();
    await expect(tip.getByText("Relic level", { exact: true })).toBeVisible();
    for (const name of ["Lifedrain", "Greater Restoration"])
      await expect(tip.getByText(name, { exact: true })).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);
  }
  // Sigmund's relic holds none the inventory knows: no gemstone in its hover.
  await cell("Sigmund").getByRole("img", { name: "Unholy Grail", exact: true }).last().hover();
  await expect(tip.getByText("Relic level", { exact: true })).toBeVisible();
  await expect(tip.getByText("Lifedrain", { exact: true })).toHaveCount(0);
  await page.mouse.move(5, 5);
  await cell("Athel").getByRole("img", { name: "Ward of the Fallen", exact: true }).last().hover();
  await expect(tip.getByText("Awakening rank", { exact: true })).toBeVisible();
});
