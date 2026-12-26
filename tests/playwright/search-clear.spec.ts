/**
 * Every free-text SEARCH box clears itself: the
 * fields could only be emptied by selecting the text and deleting it, which
 * makes a filtered screen feel stuck. `SearchField` (`src/components.tsx`) is
 * the one component behind all of them, so the button and the Escape key are
 * proved once on the champion screen and once more on a host that reaches it
 * through a different toolbar.
 *
 * The button appears only with text in the box — an empty field keeps its
 * full width, and the toolbar must not shift as the first character lands.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

test("the champion search clears from its own button, and only offers it when filled", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  const search = page.getByPlaceholder("Search name…");
  const clear = page.getByRole("button", { name: "Clear the search box" });

  // Empty: no button at all, so the field keeps its full width.
  await expect(clear).toHaveCount(0);

  await search.fill("Kael");
  await expect(page.getByText("1 of 2 champions")).toBeVisible();
  await expect(clear).toBeVisible();

  await clear.click();
  await expect(search).toHaveValue("");
  await expect(page.getByText("2 champions")).toBeVisible();
  // ...and it withdraws again with the text it cleared.
  await expect(clear).toHaveCount(0);
});

test("Escape empties the box before it reaches anything around it", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  const search = page.getByPlaceholder("Search name…");
  await search.fill("Kael");
  await expect(page.getByText("1 of 2 champions")).toBeVisible();

  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(page.getByText("2 champions")).toBeVisible();
});

test("the teams rail filter carries the same button", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();

  const rail = page.getByPlaceholder("Filter teams or champions…");
  const clear = page.getByRole("button", { name: "Clear the search box" });
  await expect(clear).toHaveCount(0);

  await rail.fill("nothing matches this");
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(rail).toHaveValue("");
  await expect(clear).toHaveCount(0);
});
