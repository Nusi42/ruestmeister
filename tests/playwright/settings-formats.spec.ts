/**
 * Settings › Language & appearance › Clock and Numbers: each rewrites every
 * time and figure in the app, apart from the language, and "As the
 * language" is where an old config starts.
 *
 * The time is the backup card's "saved" stamp (Settings), the figure Home's
 * Gems tile — two pages, so the switch is seen reaching beyond its own.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

// The stamp is read in the user's zone: fix it, so the hour is known.
test.use({ timezoneId: "UTC" });

const SAVED_MS = Date.UTC(2026, 6, 4, 15, 4);

async function open(page: Page) {
  const status = DEFAULT_RESPONSES.profile_status as Record<string, unknown>;
  await mockTauri(page, {
    overrides: { profile_status: { ...status, sync_ms: SAVED_MS } },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
}

const stamp = (page: Page) => page.getByText(/2026/).filter({ hasText: /04/ }).first();
const pick = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().click();

test("the clock: as the language, then 24-hour day first, then 12-hour", async ({ page }) => {
  await open(page);
  // English by default: the month first, a 12-hour clock.
  await expect(stamp(page)).toContainText(/Jul 4, 2026, 0?3:04\s?PM/);

  await pick(page, "24-hour");
  await expect(stamp(page)).toContainText(/4 Jul 2026, 15:04/);

  await pick(page, "12-hour");
  await expect(stamp(page)).toContainText(/Jul 4, 2026, 0?3:04\s?PM/);

  // Saved in the config's appearance, beside the palette.
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      return (saves.at(-1)?.args?.config as { appearance?: Record<string, string> } | undefined)
        ?.appearance;
    })
    .toMatchObject({ clock: "h12", numbers: "language" });
});

test("the numbers: each style reaches Home's figures", async ({ page }) => {
  await open(page);
  const gems = (text: string) =>
    page
      .getByRole("button", { name: "Home", exact: true })
      .click()
      .then(() => expect(page.getByText(text, { exact: true }).first()).toBeVisible());
  await gems("3,400");

  for (const [style, shown] of [
    ["1.234,5", "3.400"],
    ["1\u202f234,5", "3\u202f400"],
    ["1,234.5", "3,400"],
  ] as const) {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await pick(page, style);
    await gems(shown);
  }
});
