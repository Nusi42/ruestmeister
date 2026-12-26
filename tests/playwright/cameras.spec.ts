/**
 * THE CAMERAS: one button, every "copy a picture".
 * A click copies; Shift-click saves to Downloads\Rüstmeister (`save_export`).
 * The battle plan's camera copies BOTH cards, the other one first, so a
 * clipboard history ends on the tab being looked at.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";
import { pickTeamNamed } from "./picker";

async function openTeam(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: { store_get: storeWithTeams({ t1: teamOf([60, 61], { name: "Crew" }) }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
}

const copies = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "plugin:clipboard-manager|write_image")
    .length;

test("the Gear tab's camera copies the list, and Shift-click saves it", async ({ page }) => {
  await openTeam(page);
  await page.getByRole("tab", { name: /^Gear/ }).click();
  const camera = page.getByRole("button", { name: "Copy a picture of the team's gear" });
  await camera.click();
  await expect.poll(() => copies(page)).toBe(1);

  await page.getByRole("button", { name: "Copied" }).waitFor({ state: "detached" });
  await camera.click({ modifiers: ["Shift"] });
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).find((c) => c.command === "save_export")?.args.fileName,
    )
    .toMatch(/^Crew Gear .*\.png$/);
  // A save is not a copy.
  expect(await copies(page)).toBe(1);
});

test("the plan's camera copies both cards and ends on the tab on screen", async ({ page }) => {
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(page.getByRole("tab", { name: "Skill priorities" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("button", { name: "Copy pictures of both plan cards" }).click();
  await expect.poll(() => copies(page)).toBe(2);
  // Back on the tab it was pressed on.
  await expect(page.getByRole("tab", { name: "Skill priorities" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("the Optimizer's camera copies the open tab, and one picture per member of a team", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, {
    overrides: { store_get: storeWithTeams({ t1: teamOf([60, 61], { name: "Crew" }) }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  await page.getByRole("button", { name: "Copy a picture of this tab" }).click();
  await expect.poll(() => copies(page)).toBe(1);

  await pickTeamNamed(page, "Crew");
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  await page.getByRole("button", { name: "Copy a picture of this tab for every member" }).click();
  // Two members: two more pictures.
  await expect.poll(() => copies(page)).toBe(3);
});
