/**
 * EVERY FACE OF OURS IS THE SAME CHAMPION: a member's
 * portrait opens her one champion menu on right-click, and the Teams card
 * names its two stat columns, Saved then Now. Also the two Settings additions
 * of the same day: the page searched in place (cards that miss dim), and the
 * colour-blind palette, which the whole app follows through one attribute.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";

const KAEL_ID = 60;

test("a member's portrait opens her champion menu, and her card names Saved and Now", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...(storeWithTeams({ t1: teamOf([KAEL_ID], { name: "Crew" }) }) as object),
        // A stat sheet, so the card has its two stat columns.
        bonuses: {
          heroes: {
            [KAEL_ID]: {
              base: { Health: 15_000, Attack: 1_000, Defence: 1_000, Speed: 100 },
              total: {},
              artifacts: {},
            },
          },
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // The two columns, saved first (beside the saved gear's map).
  // Her portrait: the thing whose menu is titled by her name.
  const card = page.locator('[data-row-menu^="Kael"]').first();
  await expect(card).toBeVisible();
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Now", { exact: true }).first()).toBeVisible();

  // Right-click: HER menu, its verbs, and the hover outline's name on it.
  await card.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Champion", { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Optimize this champion/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Masteries/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Tags/ })).toBeVisible();

  // Optimize takes her to the Optimizer.
  await menu.getByRole("menuitem", { name: /Optimize this champion/ }).click();
  // The page's own title says where it landed (the app bar names the page).
  await expect(page.getByRole("button", { name: "How the Optimizer works" })).toBeVisible();
});

test("the Settings page is searched in place: cards that miss step back", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  const search = page.getByPlaceholder("Search settings…");
  // On the Reset row, never pushing it to a line of its own.
  const reset = page.getByRole("button", { name: /Reset/ }).first();
  const [s, r] = [(await search.boundingBox())!, (await reset.boundingBox())!];
  expect(Math.abs(s.y + s.height / 2 - (r.y + r.height / 2))).toBeLessThan(4);

  await search.fill("color-blind");
  await expect(page.locator("[data-search-miss]").first()).toBeAttached();
  const appearance = page.getByText("Language & appearance", { exact: true });
  await expect(
    appearance.locator("xpath=ancestor::*[@data-search-miss]"),
    "the matching card stays lit",
  ).toHaveCount(0);

  // A VALUE is found too: the port's number lives only in its field, which
  // is marked as a whole.
  await search.fill("42790");
  await expect(page.locator("[data-search-field]").first()).toBeVisible();
  await expect(
    page
      .getByText("Game connection", { exact: true })
      .locator("xpath=ancestor::*[@data-search-miss]"),
  ).toHaveCount(0);

  await search.fill("");
  await expect(page.locator("[data-search-miss]")).toHaveCount(0);
});

test("a colour-blind palette is the app's, from the moment it is picked", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-color-blind", "normal");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Red-green" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-color-blind", "okabeIto");
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      return (saves.at(-1)?.args?.config as { appearance?: { color_blind?: string } } | undefined)
        ?.appearance?.color_blind;
    })
    .toBe("okabeIto");
});
