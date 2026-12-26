/**
 * The RUN card offers ONE press: Keep in queue (Optimizer rework). It is a DO
 * press, so it is outlined; running is the queue's filled ▶. There is no caret
 * and no menu of other ways — a lone champion keeps free, a team keeps
 * reserving, and the press never grows with the subject (the defect these
 * specs were written against when it became three presses).
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { buildTeam } from "./picker";

/** The RUN card's presses: every button named "Keep in queue" / "Kept in
 *  queue". Matched by label rather than by a container — the card itself is a
 *  themed Box rather than a MUI Card. A locator, so the assertion waits for
 *  the page to draw them. */
function runButtons(page: Page) {
  return page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ });
}

/** Is this press the emphasized one? The theme's named `primary` variant
 *  renders as `MuiButton-primary` — that class IS the look, so it is what
 *  "which one commits" reads. */
async function isFilled(page: Page, name: RegExp | string): Promise<boolean> {
  const cls = (await page.getByRole("button", { name }).first().getAttribute("class")) ?? "";
  return /MuiButton-primary/.test(cls);
}

async function openOptimizer(page: Page) {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

/** Picks BOTH fixture champions, which is what makes the subject a team. */
async function makeTeam(page: Page) {
  const dialog = await buildTeam(page, ["Kael", "Athel"]);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Team" })).toBeVisible();
}

test("a lone champion gets ONE press, an outlined one", async ({ page }) => {
  await openOptimizer(page);

  await expect(runButtons(page)).toHaveText(["Keep in queue"]);
  // A DO press is outlined; the queue's ▶ is the one GO.
  expect(await isFilled(page, "Keep in queue")).toBe(false);
  // No caret, no other ways.
  await expect(page.getByRole("button", { name: /other way/i })).toHaveCount(0);
});

test("the press stays ONE when a champion joins a team — the subject widens", async ({ page }) => {
  await openOptimizer(page);
  await makeTeam(page);

  // The SET of presses does not grow: it used to become three the moment a
  // champion joined a team.
  await expect(runButtons(page)).toHaveText(["Keep in queue"]);
  await expect(page.getByRole("button", { name: /other way/i })).toHaveCount(0);
});

/**
 * NOTHING can run: the mock account carries no stat capture. The press is then
 * dead, and its hover says what it waits on — the anchor span takes the
 * pointer events the disabled button swallows.
 */
test("with the subject blocked the press is dead and says why", async ({ page }) => {
  await openOptimizer(page);

  const press = page.getByRole("button", { name: "Keep in queue", exact: true });
  await expect(press).toBeDisabled();
  await press.hover({ force: true });
  await expect(
    page.getByText(/sync while the game is running|No gear synced yet/).first(),
  ).toBeVisible();
});
