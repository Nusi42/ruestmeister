/**
 * The first start under the new name offers the old app's data: one Enter
 * takes it over, "Start fresh" leaves it, a failed copy can be tried again.
 */
import { expect, test } from "./fixtures";
import { defaultConfigForTest, fails, mockTauri, readInvokeLog, slow } from "./tauri-mock";

const OFFERED = { offered: true, available: true, percent: null };
const TITLE = "Rüstmeister found rslpLAy on this PC";

test("Enter takes everything over and removes the old app", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      take_over_state: { offered: true, available: true, percent: 42 },
      take_over_start: slow(null),
    },
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog.getByRole("button", { name: "Take it over" })).toBeFocused();
  await expect(dialog.getByRole("checkbox", { name: /remove the old/ })).toBeChecked();
  await page.keyboard.press("Enter");

  await expect(dialog.getByText("Copying… 42%")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Start fresh" })).toBeDisabled();
  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "take_over_start").map((c) => c.args)).toEqual([
    { removeOld: true },
  ]);
  // The old app goes only once a start on its data worked.
  expect(calls.filter((c) => c.command === "take_over_finish")).toEqual([]);
});

test("an unticked box keeps the old app", async ({ page }) => {
  await mockTauri(page, {
    overrides: { take_over_state: OFFERED, take_over_start: slow(null) },
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await dialog.getByRole("checkbox", { name: /remove the old/ }).uncheck();
  await dialog.getByRole("button", { name: "Take it over" }).click();
  await expect(dialog.getByRole("progressbar")).toBeVisible();
  const calls = await readInvokeLog(page);
  expect(calls.find((c) => c.command === "take_over_start")?.args).toEqual({ removeOld: false });
});

test("Start fresh is the only other way out, and the app starts", async ({ page }) => {
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      take_over_state: OFFERED,
      get_config: { ...config, about: { ...config.about, seen_version: "" } },
    },
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  // The About box of a first start waits for the answer.
  await expect(page.getByRole("dialog")).toHaveCount(1);

  await dialog.getByRole("button", { name: "Start fresh" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("tab", { name: "What's new" })).toBeVisible();
  const calls = await readInvokeLog(page);
  expect(calls.filter((c) => c.command === "take_over_decline")).toHaveLength(1);
  expect(calls.filter((c) => c.command === "take_over_start")).toEqual([]);
});

test("a failed copy says why and can be tried again", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      take_over_state: OFFERED,
      take_over_start: fails(JSON.stringify({ key: "backend.takeOverOldRuns" })),
    },
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: TITLE });
  await dialog.getByRole("button", { name: "Take it over" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "The old app is still open. Close it, then try again.",
  );
  await expect(dialog.getByRole("button", { name: "Try again" })).toBeEnabled();
});

test("without old data nothing is asked, and an earlier take-over is finished", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "take_over_finish"))
    .toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
