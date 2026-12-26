/**
 * A LOCKED TEAM'S DEAD CONTROLS: wherever a team is
 * edited — the Teams page's tabs, the Optimizer — a control the lock holds
 * shows the "not allowed" cursor, never the pointer, text or grab of a live
 * one, and a click on it pulses the lock glyph in place so the user sees
 * why nothing happened. The Optimizer shows the team's lock too, and it
 * unlocks and locks the team there as on the Teams page.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL = 1001;
const SEER = 2001;
const SLASH = 10011;
const KIT = [{ typeId: SLASH, name: "Slash", cooldown: 0, form: 1, side: "enemy" }];

function mock(locked: boolean) {
  return {
    ...distinctHeroes(),
    hero_search: [
      heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
      heroRow(SEER, "Seer", "High Elves", "spirit", "epic"),
    ],
    hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: KIT }),
    store_get: storeWithTeams(
      {
        t1: teamOf([60, 62], {
          name: "Crew",
          locked,
          battle: {
            place: { t: "stage", stageId: 7 },
            plan: [
              {
                kind: "cast",
                id: "n1",
                champ: { type_id: KAEL, name: "Kael" },
                skill: SLASH,
                target: { t: "gameDefault" },
              },
            ],
          },
        }),
      },
      { athelTypeId: ATHEL_DISTINCT, champions: [{ id: 62, typeId: SEER, name: "Seer" }] },
    ),
  };
}

const cursorOf = (el: Locator) => el.evaluate((e) => getComputedStyle(e).cursor);

/** Whether a lock glyph is pulsing right now (a running animation on it). */
async function pulsing(page: Page) {
  return page
    .getByTestId("lock-mark")
    .first()
    .evaluate((e) => e.getAnimations().length > 0);
}

async function openTeams(page: Page, locked: boolean) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, { overrides: mock(locked) });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Crew").first()).toBeVisible();
}

test("a locked team's dead controls say so, and a click on one pulses the lock", async ({
  page,
}) => {
  await openTeams(page, true);

  // Team tab: a member tile picks up nothing, Add champions is dead.
  const tile = page.getByRole("button", { name: "Kael", exact: true }).first();
  const add = page.getByRole("button", { name: "Add champions…" });
  expect(await cursorOf(tile)).toBe("not-allowed");
  expect(await cursorOf(add)).toBe("not-allowed");
  // Its hover still says why.
  await add.hover();
  await expect(page.getByRole("tooltip")).toContainText("The team is locked.");

  // A click pulses the lock — in place: the button around it does not move.
  const unlock = page.getByRole("button", { name: "Unlock team" });
  const box = await unlock.boundingBox();
  expect(await pulsing(page)).toBe(false);
  await add.click({ force: true });
  expect(await pulsing(page)).toBe(true);
  expect(await unlock.boundingBox()).toEqual(box);

  // A live control in the same place keeps its own cursor: the Battle goal
  // card opens the Battle plan tab, a look that changes nothing.
  expect(await cursorOf(page.getByText("No goal yet."))).toBe("pointer");

  // Battle plan tab: a kit rail tile drags nothing, a plan chip edits nothing.
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const ifTile = page.getByTestId("rail-target").first();
  await expect(ifTile).toBeVisible();
  expect(await cursorOf(ifTile)).toBe("not-allowed");
  await page.mouse.move(0, 0);
  await expect.poll(() => pulsing(page)).toBe(false);
  await ifTile.click();
  expect(await pulsing(page)).toBe(true);
});

test("an unlocked team's controls keep their own cursors and pulse nothing", async ({ page }) => {
  await openTeams(page, false);
  const tile = page.getByRole("button", { name: "Kael", exact: true }).first();
  expect(await cursorOf(tile)).toBe("grab");
  expect(await cursorOf(page.getByRole("button", { name: "Add champions…" }).first())).toBe(
    "pointer",
  );
  await expect(page.getByTestId("lock-mark")).toHaveCount(0);
});

test("the Optimizer shows a locked team's lock, and its dead controls pulse it", async ({
  page,
}) => {
  await openTeams(page, true);
  await page.getByRole("button", { name: "Optimize", exact: true }).click();

  await expect(page.getByTestId("lock-mark")).toBeVisible();

  // The Team tab's cards are dead for a locked team: a field, a toggle.
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  const squishy = page.getByRole("button", { name: "Squishy" });
  expect(await cursorOf(squishy)).toBe("not-allowed");
  expect(await cursorOf(page.locator("fieldset:disabled input").first())).toBe("not-allowed");
  await expect.poll(() => pulsing(page)).toBe(false);
  await squishy.click({ force: true });
  expect(await pulsing(page)).toBe(true);

  // A member chip still picks her; its drag is what the lock holds.
  const chip = page.getByRole("button", { name: "Seer", exact: true }).first();
  expect(await cursorOf(chip)).toBe("pointer");
});

test("the Optimizer's lock unlocks the team and locks it again", async ({ page }) => {
  await openTeams(page, true);
  await page.getByRole("button", { name: "Optimize", exact: true }).click();
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  const squishy = page.getByRole("button", { name: "Squishy" });
  expect(await cursorOf(squishy)).toBe("not-allowed");

  await page.getByRole("button", { name: "Unlock team" }).click();
  await expect(page.getByTestId("lock-mark")).toHaveCount(0);
  await expect.poll(() => cursorOf(squishy)).not.toBe("not-allowed");

  await page.getByRole("button", { name: "Lock team" }).click();
  await expect(page.getByTestId("lock-mark")).toBeVisible();
  await expect.poll(() => cursorOf(squishy)).toBe("not-allowed");

  // The write reached the store: the Teams page agrees.
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByRole("button", { name: "Unlock team" })).toBeVisible();
});
