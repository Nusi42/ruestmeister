/**
 * The "+N" chip of a face strip: its hover is the WHOLE team
 * (`TeamPlate`, `src/rosterPicker.tsx`). Up to `teamPlate.named` (24)
 * members every face with its name, in team order; from 25 up the first
 * faces, how many more, and the team by rarity — a team of 300 is a real
 * team (mass equipping), so that plate must stay small and open fast.
 *
 * On the made-up demo account (`demo-account.ts`), its roster cloned out to
 * 300 copies, in the Optimizer's team list (one `FaceStrip` per team row,
 * the same strip every page draws).
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { demoHeroSearch, demoStore } from "./demo-account";
import { openSubject } from "./picker";

// `CONTROLS.teamPlate` (`src/theme.ts`, which a spec cannot import): the
// largest team drawn with names, the grid's cap, and the plate's measure
// (`tipMaxW`).
const NAMED = 24;
const GRID = 40;
const TIP_MAX_W = 300;
const SHOTS = process.env.TEAM_HOVER_SHOTS;

type Row = { id: number; name: string; rarity: number };

/** The demo roster, cloned out to `n` copies (made-up ids from 5000). */
function bigStore(n: number) {
  const store = demoStore() as Record<string, unknown> & {
    champions: { champions: Row[] };
  };
  const own = store.champions.champions;
  const champions = Array.from({ length: n }, (_, i) => ({
    ...own[i % own.length]!,
    id: 5000 + i,
  }));
  const team = (name: string, size: number) => {
    const order = champions.slice(0, size).map((c) => c.id);
    return {
      name,
      color: "#5b8def",
      unnamed: false,
      group: null,
      order,
      entries: Object.fromEntries(order.map((id) => [String(id), { savedAt: 1, gear: {} }])),
      plan: null,
    };
  };
  return {
    store: {
      ...store,
      champions: { champions },
      teams: {
        order: ["t24", "t25", "t300"],
        teams: {
          t24: team(`Team of ${NAMED}`, NAMED),
          t25: team(`Team of ${NAMED + 1}`, NAMED + 1),
          t300: team("Team of 300", 300),
        },
        groups: [],
      },
    },
    champions,
  };
}

async function openTeams(page: Page) {
  const { store, champions } = bigStore(300);
  // The game's own rarity names, as the corpus spells them ("Legendary"):
  // the frame colour and the rarity line both key on them.
  const heroes = demoHeroSearch().map((h) => ({
    ...h,
    rarity: h.rarity.charAt(0).toUpperCase() + h.rarity.slice(1),
  }));
  await mockTauri(page, { overrides: { store_get: store, hero_search: heroes } });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  const dialog = await openSubject(page, "Team");
  return { dialog, champions };
}

/** Point at a team row's "+N" and return its open hover. */
async function hoverMore(page: Page, dialog: ReturnType<Page["getByRole"]>, team: string) {
  const row = dialog.getByRole("menuitem").filter({ hasText: team });
  await row.getByText(/^\+\d+$/).hover();
  return page.getByRole("tooltip").filter({ hasText: /champions/ });
}

test(`a team of ${NAMED} shows every face with its name, in team order`, async ({ page }) => {
  const { dialog, champions } = await openTeams(page);
  const tip = await hoverMore(page, dialog, `Team of ${NAMED}`);
  await expect(tip.getByText(`${NAMED} champions`)).toBeVisible();
  const plate = tip.locator('[data-team-plate="named"]');
  await expect(plate.locator("img")).toHaveCount(NAMED);
  // Every name written out, in the team's order.
  const names = await plate.locator(":scope > div > span").allTextContents();
  // Each has a copy on the account, so each wears a number.
  expect(names).toEqual(champions.slice(0, NAMED).map((c) => `${c.name}\u00A0I`));
  // Inside the window: the plate is never cut.
  const box = (await tip.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(1000);
  if (SHOTS) await tip.screenshot({ path: `${SHOTS}/team-hover-24.png` });
});

test(`a team of ${NAMED + 1} turns to the grid`, async ({ page }) => {
  const { dialog } = await openTeams(page);
  const tip = await hoverMore(page, dialog, `Team of ${NAMED + 1}`);
  await expect(tip.locator('[data-team-plate="grid"]')).toBeVisible();
  await expect(tip.locator('[data-team-plate="named"]')).toHaveCount(0);
  // All 25 drawn (under the grid cap), so nothing is "more".
  await expect(tip.locator("img")).toHaveCount(NAMED + 1);
  await expect(tip.getByText(/^\d+ more$/)).toHaveCount(0);
});

test("a team of 300 shows the capped grid, how many more, and the team by rarity — fast", async ({
  page,
}) => {
  const { dialog, champions } = await openTeams(page);
  const row = dialog.getByRole("menuitem").filter({ hasText: "Team of 300" });
  const chip = row.getByText(/^\+\d+$/);
  await chip.scrollIntoViewIfNeeded();
  const t0 = Date.now();
  await chip.hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "300 champions" });
  await expect(tip).toBeVisible();
  // The plate draws what the strip holds: no per-face fetch, no wait.
  expect(Date.now() - t0).toBeLessThan(2000);

  const cap = GRID;
  await expect(tip.locator("img")).toHaveCount(cap);
  await expect(tip.getByText(`${300 - cap} more`)).toBeVisible();
  // The rarity line counts the whole team, highest rarity first.
  const RARITY = ["", "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"];
  const counts = new Map<string, number>();
  for (const c of champions)
    counts.set(RARITY[c.rarity]!, (counts.get(RARITY[c.rarity]!) ?? 0) + 1);
  const line = [...RARITY]
    .reverse()
    .filter((r) => counts.has(r))
    .map((r) => `${counts.get(r)} ${r}`)
    .join(" · ");
  await expect(tip.getByText(line, { exact: true })).toBeVisible();
  // Within the plate's measure.
  const box = (await tip.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(TIP_MAX_W + 1);
  if (SHOTS) await tip.screenshot({ path: `${SHOTS}/team-hover-300.png` });
});
