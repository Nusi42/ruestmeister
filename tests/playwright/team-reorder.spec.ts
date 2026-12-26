/**
 * TEAM RAIL REORDER — a team dragged onto another takes its slot.
 *
 * Pulling a team UP to the row above was near impossible:
 * a drop landed the team BEFORE the row it hit, so a one-row
 * pull down did nothing, and the heading's zone right above a group's first
 * row filed an overshoot at the END of the group — the team jumped to the
 * bottom. What this pins:
 *
 *  - a drop on a team takes that team's slot in the rail, one row or several,
 *    up or down (`pointerDrag` in `./drag.ts` is the gesture);
 *  - a drop on a group's heading puts the team at the TOP of that group,
 *    so an overshoot past the first row still lands where it was aimed;
 *  - the dragged row stays inside the rail's scroll pane: a hand that drifts
 *    sideways must not grow the pane (a scrollbar appeared, every row
 *    narrowed, and the drop read the wrong row).
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, confirmDialog } from "./confirm";
import { pointerDrag } from "./drag";
import { DEFAULT_RESPONSES, learns, mockTauri } from "./tauri-mock";

/** Three named teams, in this order. The middle one is LOCKED: a lock is
 *  about what a team is, not where it is filed, so it moves like the rest. */
function dump() {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const mk = (name: string, locked = false) => ({
    name,
    unnamed: false,
    locked,
    color: "#4dd0c0",
    entries: {},
    plan: null,
  });
  return {
    ...base,
    ui: { lastChampionId: 60 },
    teams: {
      order: ["t1", "t2", "t3"],
      teams: { t1: mk("Alpha crew"), t2: mk("Bravo crew", true), t3: mk("Charlie crew") },
    },
  };
}

async function openTeams(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: learns(dump()) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Alpha crew").first()).toBeVisible();
}

/** A team's row in the rail. */
const railTeam = (page: Page, name: string) =>
  page.getByRole("button").filter({ hasText: new RegExp(`^${name}`) });
/** Every rail row, top to bottom. */
const rows = (page: Page) => page.locator('[role="button"]').filter({ hasText: /crew/ });

test("one row up", async ({ page }) => {
  await openTeams(page);
  await pointerDrag(page, railTeam(page, "Bravo crew"), railTeam(page, "Alpha crew"));
  await expect(rows(page)).toHaveText([/^Bravo crew/, /^Alpha crew/, /^Charlie crew/]);
});

test("two rows up", async ({ page }) => {
  await openTeams(page);
  await pointerDrag(page, railTeam(page, "Charlie crew"), railTeam(page, "Alpha crew"));
  await expect(rows(page)).toHaveText([/^Charlie crew/, /^Alpha crew/, /^Bravo crew/]);
});

test("one row down", async ({ page }) => {
  await openTeams(page);
  await pointerDrag(page, railTeam(page, "Alpha crew"), railTeam(page, "Bravo crew"));
  await expect(rows(page)).toHaveText([/^Bravo crew/, /^Alpha crew/, /^Charlie crew/]);
});

test("two rows down", async ({ page }) => {
  await openTeams(page);
  await pointerDrag(page, railTeam(page, "Alpha crew"), railTeam(page, "Charlie crew"));
  await expect(rows(page)).toHaveText([/^Bravo crew/, /^Charlie crew/, /^Alpha crew/]);
});

test("a drop on a heading lands at the top of its group", async ({ page }) => {
  await openTeams(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New group" }).click();
  await page.getByLabel("Group name").fill("Weekend");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // File two teams by menu, so the group has a first row to overshoot.
  for (const name of ["Alpha crew", "Bravo crew"]) {
    await railTeam(page, name).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to group" }).click();
    await page.getByRole("menuitem", { name: "Weekend", exact: true }).click();
  }
  await expect(rows(page)).toHaveText([/^Alpha crew/, /^Bravo crew/, /^Charlie crew/]);
  // A raw press does not wait the way a click does: the menu's closing
  // animation still holds a backdrop over the rail for a moment (and a role
  // query would not see the fading menu — it is aria-hidden by then).
  await expect(page.locator('[role="menu"]')).toHaveCount(0);

  await pointerDrag(
    page,
    railTeam(page, "Bravo crew"),
    page.getByText("Weekend", { exact: true }).first(),
  );
  await expect(rows(page)).toHaveText([/^Bravo crew/, /^Alpha crew/, /^Charlie crew/]);
});

test("a diagonal pull stays inside the rail and still lands", async ({ page }) => {
  await openTeams(page);
  const a = (await railTeam(page, "Charlie crew").boundingBox())!;
  const b = (await railTeam(page, "Alpha crew").boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2);
  // Onto the top row, but well to the right of the rail.
  await page.mouse.move(b.x + b.width / 2 + 80, b.y + b.height / 2, { steps: 10 });
  // Once the row has visibly moved, the scroll pane's content is no wider
  // than the pane — the row was pulled straight up, not out to the side.
  const row = railTeam(page, "Charlie crew").locator("..");
  await expect.poll(() => row.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");
  const grew = await row.evaluate((el) => {
    let pane: HTMLElement | null = el as HTMLElement;
    while (pane && getComputedStyle(pane).overflowY !== "auto") pane = pane.parentElement;
    return pane ? pane.scrollWidth > pane.clientWidth : "no pane";
  });
  expect(grew).toBe(false);
  await page.mouse.up();
  await expect(rows(page)).toHaveText([/^Charlie crew/, /^Alpha crew/, /^Bravo crew/]);
});

test("a team dragged onto the bar is deleted after asking; a locked one is not", async ({
  page,
}) => {
  await openTeams(page);
  const bin = page.getByTestId("drop-bin");
  // A LOCKED team still drags (to move it), but the bar never shows for it:
  // it would promise a delete it cannot do.
  const locked = (await railTeam(page, "Bravo crew").boundingBox())!;
  await page.mouse.move(locked.x + locked.width / 2, locked.y + locked.height / 2);
  await page.mouse.down();
  await page.mouse.move(locked.x + locked.width / 2 + 12, locked.y + locked.height / 2, {
    steps: 3,
  });
  await expect(page.getByText("Bravo crew")).not.toHaveCount(0);
  await expect(bin).toHaveCount(0);
  await page.mouse.up();
  await expect(confirmDialog(page)).toHaveCount(0);

  await pointerDrag(page, railTeam(page, "Charlie crew"), bin);
  await acceptConfirm(page, "Delete");
  await expect(rows(page)).toHaveText([/^Alpha crew/, /^Bravo crew/]);
});
