/**
 * The Places page: the place picker as a page to look
 * a place up — no dialog, nothing to apply, and no Use in a row's menu.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { regionButton } from "./stage-picker";

test("Places shows the picker as a page, with nothing to apply", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Places", exact: true }).click();

  const body = page.locator("body");
  const search = page.getByPlaceholder("Search places and champions");
  await expect(search).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Campaign is listed; Siege, a player-versus-player area with no line-up
  // to look up, is not.
  await expect(page.getByRole("button", { name: /^Campaign/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^siege/i })).toHaveCount(0);

  await search.fill("kaerok");
  await regionButton(body, "Kaerok Castle").click();
  await expect(regionButton(body, "Kaerok Castle")).toHaveAttribute("aria-current", "true");

  // A row's menu stars; there is nothing to pick a champion for.
  const row = page.getByRole("button").filter({ hasText: "Highest on this stage" }).first();
  await row.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /star/i })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /^Pick/ })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: /Use this enemy|Fight here/ })).toHaveCount(0);
});

test("Places goes to the stage open in the game", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  // Campaign 1-5.
  await mockTauri(page, { overrides: { picker_stage: 1011005 } });
  await page.goto("/");
  await page.getByRole("button", { name: "Places", exact: true }).click();
  await page.getByRole("button", { name: "Show the game's stage" }).click();
  await expect(regionButton(page.locator("body"), "Kaerok Castle")).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByRole("slider")).toHaveAttribute("aria-valuenow", "5");
});

test("with no team selection open in the game, Places says to open one", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Places", exact: true }).click();
  await page.getByRole("button", { name: "Show the game's stage" }).click();
  await expect(page.getByText("Open a stage's team selection in the game first.")).toBeVisible();
});

test("Go there opens the place shown in the game, and stays on it", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { picker_stage: 1011005 } });
  await page.goto("/");
  await page.getByRole("button", { name: "Places", exact: true }).click();
  const go = page.getByRole("button", { name: "Go there", exact: true });
  await expect(go).toBeDisabled();
  await page.getByRole("button", { name: "Show the game's stage" }).click();
  await go.click();
  await expect(page.getByRole("status").filter({ hasText: "Opened" })).toBeVisible();
  const call = (await readInvokeLog(page)).find((c) => c.command === "open_place");
  expect(call?.args).toMatchObject({ fight: { stageId: 1011005 } });
  await expect(page.getByRole("slider")).toHaveAttribute("aria-valuenow", "5");
});
