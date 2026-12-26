/**
 * The Gear screen's improvement chance (the sellfile engine's figure): off
 * until a control for it is used, then filterable, shown on the card and
 * sortable. Costs the engine several times a verdict, so the page must not
 * ask before one of the controls is on.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { fails, mockTauri, readInvokeLog } from "./tauri-mock";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };
const VERDICTS = {
  fileName: "s.hsf",
  items: [
    { id: 9001, keep: true, matched: true },
    { id: 9002, keep: false, matched: true },
  ],
};
const CHANCES = { "9001": 80, "9002": 10 };

async function openGear(page: Page, chances: unknown = CHANCES) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      sfc_verdicts: VERDICTS,
      sfc_improvement_chances: chances,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
  await page
    .getByRole("button", { name: /filter/i })
    .first()
    .click();
  await layoutSettled(page);
}

const asked = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "sfc_improvement_chances").length;

test("the engine is not asked until a control is used, then the band narrows", async ({ page }) => {
  await openGear(page);
  expect(await asked(page)).toBe(0);
  await expect(page.getByText("80%", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "75% and up" }).click();
  await expect(page.getByText("1 piece", { exact: false })).toBeVisible();
  expect(await asked(page)).toBeGreaterThan(0);
});

test("show writes the chance on each card", async ({ page }) => {
  await openGear(page);
  await page.getByRole("button", { name: "Show safeguard chance" }).click();
  // A glyph and the figure; the words are the hover's.
  await expect(page.getByText("80%", { exact: true })).toBeVisible();
});

test("a failed read says why on the bands' hover", async ({ page }) => {
  await openGear(page, fails(JSON.stringify({ key: BACKEND_MSG.SELLFILE_ENGINE_MISSING })));
  await page.getByRole("button", { name: "75% and up" }).click();
  await expect.poll(() => asked(page)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "75% and up" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Reinstall the app");
});
