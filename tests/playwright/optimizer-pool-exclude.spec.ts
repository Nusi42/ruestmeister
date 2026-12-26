/**
 * Excluding a champion's gear from the pool, from the champion picker's own
 * right-click menu — the second way to reach the
 * `excludedChampions` list the Pool card's dialog already edits.
 *
 * The menu item is OPT-IN on the table (`excludedFromPool`) and wired only by
 * the Optimizer's picker, because it edits the optimized champion's settings:
 * on the Champions page or a team picker it would silently change a
 * champion the user cannot see. These specs pin both halves — that it works
 * where it is offered, and that it is not offered anywhere else.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { SUBJECT_BUTTON } from "./picker";

/** The account with champion 60 selected and other champions' gear in play —
 *  what it takes for the exclusion list to mean anything. */
function poolStore(excluded: number[] = [], othersGear = true) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.settings = {
    "60": { ehpPriority: 100, pool: { othersGear, excludedChampions: excluded } },
  };
  dump.ui = { lastChampionId: 60 };
  return dump;
}

/** Opens the optimizer's champion picker. */
async function openPicker(page: Page, store: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: store } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

/** The last `excludedChampions` written to the store. */
async function savedExclusions(page: Page): Promise<number[] | undefined> {
  const saves = (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");
  const last = saves[saves.length - 1];
  return (last?.args.settings as { pool?: { excludedChampions?: number[] } } | undefined)?.pool
    ?.excludedChampions;
}

test("right-clicking a champion excludes her gear, and offers it back", async ({ page }) => {
  await openPicker(page, poolStore());
  await page.getByRole("dialog").getByText("Athel").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /Exclude their gear/ }).click();

  // It lands in the optimized champion's settings, not anywhere else.
  await expect.poll(() => savedExclusions(page)).toEqual([61]);

  // Re-opening the menu on her now offers the way back — the item is a
  // toggle, so a mis-click is undone where it was made.
  await page.getByRole("dialog").getByText("Athel").first().click({ button: "right" });
  const back = page.getByRole("menuitem", { name: /Use their gear again/ });
  await expect(back).toBeVisible();
  await back.click();
  await expect.poll(() => savedExclusions(page)).toEqual([]);
});

test("the champion being optimized is never offered — her own gear always counts", async ({
  page,
}) => {
  await openPicker(page, poolStore());
  // Kael (60) is the selected champion; her gear is always in her own pool,
  // so excluding her would store a choice with no effect. Scoped to the
  // dialog — her name also sits on the picker button behind it.
  await page.getByRole("dialog").getByText("Kael").first().click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(/Exclude|gear again/)).toHaveCount(0);
  // The rest of the menu is still there.
  await expect(menu.getByRole("menuitem", { name: "Tags", exact: true })).toBeVisible();
});

test("with other champions' gear off there is nothing to exclude", async ({ page }) => {
  await openPicker(page, poolStore([], false));
  await page.getByRole("dialog").getByText("Athel").first().click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  // The search only ever uses the champion's own pieces, so the item would
  // store a choice that changes nothing.
  await expect(menu.getByText(/Exclude|gear again/)).toHaveCount(0);
});

test("the Champions page does not offer it — those settings are not on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: poolStore() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByText("Athel").first().click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByText(/Exclude|gear again/)).toHaveCount(0);
});
