/**
 * A saved preset has a PLACE: the pick list holds back
 * what was put away, the Manage dialog is where a list is arranged, and a
 * config says up front when its scores assume theorycrafted gear.
 *
 * The three things these specs pin, because each is invisible until it breaks:
 *  - a hidden preset leaves the pick list but is still THERE, one click away;
 *  - a move writes the new order back to the store (a move that only reorders
 *    the screen is lost on the next launch);
 *  - the theorycraft flag reads the config's own settings, not the live ones.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, presetRow, readInvokeLog } from "./tauri-mock";

/** Three configs: the middle one theorycrafted (a level-16 pool run), the
 *  last one put away. */
const CONFIGS = {
  store_get: {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    presets: [
      presetRow("cfg-a", "Arena Kael", { order: 0 }),
      presetRow("cfg-b", "Dragon 25", { order: 1, settings: { pool: { level16: true } } }),
      presetRow("cfg-c", "Old attempt", { order: 2, hidden: true }),
    ],
  },
};

async function openConfigMenu(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: CONFIGS });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "No config" }).click();
  return page.getByRole("menu");
}

/** The Manage dialog, opened through the menu that owns it. */
async function openManage(page: Page) {
  const menu = await openConfigMenu(page);
  await menu.getByRole("menuitem", { name: /^Manage…/ }).click();
  return page.getByRole("dialog").filter({ hasText: "Saved configs" });
}

test("the pick list holds hidden configs back, and hands them over on request", async ({
  page,
}) => {
  const menu = await openConfigMenu(page);
  await expect(menu.getByRole("menuitem", { name: /Arena Kael/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Old attempt/ })).toHaveCount(0);

  // The count is the whole point: a shorter list has to read as a choice.
  const reveal = menu.getByRole("menuitem", { name: /Show hidden \(1\)/ });
  await expect(reveal).toBeVisible();
  await reveal.click();

  // …and revealing does not close the menu you are picking from.
  const revealed = menu.getByRole("menuitem", { name: /Old attempt/ });
  await expect(revealed).toBeVisible();
  // Put away, and marked as such — a crossed-eye MARK carrying the word as
  // its accessible name, the same glyph the row's own Hide button wears.
  await expect(revealed.getByRole("img", { name: "hidden" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Show hidden/ })).toHaveCount(0);
});

test("a config that assumes theorycrafted gear says so before it is loaded", async ({ page }) => {
  // The app's one theorycraft MARK — a flask carrying the word as its
  // accessible name, the same glyph the run history and the pieces panel
  // draw.
  const menu = await openConfigMenu(page);
  const craft = (name: RegExp) =>
    menu.getByRole("menuitem", { name }).getByRole("img", { name: "theorycraft" });
  await expect(craft(/Dragon 25/)).toBeVisible();
  // The plain one stays plain — the flag reads each config's OWN settings.
  await expect(craft(/Arena Kael/)).toHaveCount(0);
});

test("Manage shows the whole list, hidden ones included", async ({ page }) => {
  const manage = await openManage(page);
  await expect(manage.getByText("Old attempt")).toBeVisible();
  await expect(manage.getByText("Arena Kael")).toBeVisible();
  await expect(manage.getByText("Dragon 25")).toBeVisible();
});

test("moving a config keeps its new place — on screen and in the store", async ({ page }) => {
  const manage = await openManage(page);
  const names = () => manage.locator(".MuiDialogContent-root p").filter({ hasText: /\S/ });
  // A ROW is the innermost box that both names the config and carries its own
  // controls — the list around it names every config, the name box inside it
  // carries no controls.
  const rowOf = (name: string) =>
    manage
      .locator(".MuiStack-root")
      .filter({ hasText: name })
      .filter({ has: page.getByRole("button", { name: "Move up" }) })
      .last();

  await expect(names().first()).toHaveText("Arena Kael");
  // The top row cannot go up — the end of a list is not a place to fall off.
  await expect(rowOf("Arena Kael").getByRole("button", { name: "Move up" })).toBeDisabled();

  await rowOf("Dragon 25").getByRole("button", { name: "Move up" }).click();
  await expect(names().first()).toHaveText("Dragon 25");

  // Both rows that changed number are written back, with the numbers the
  // screen now shows. Anything less and the order dies with the window.
  const written = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_preset")
    .map((c) => ({
      id: c.args.id,
      order: (c.args.preset as { order?: number }).order,
    }));
  expect(written).toEqual([
    { id: "cfg-b", order: 0 },
    { id: "cfg-a", order: 1 },
  ]);
});

/** The panel bars are the same control one level down, over presets that
 *  share one store table but NOT one list: each scope has its own. */
const PANELS = {
  store_get: {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    presets: [
      presetRow("pan-1", "Speed first", { scope: "stats", order: 0 }),
      presetRow("pan-2", "Retired weights", { scope: "stats", order: 1, hidden: true }),
      // Stored under the scope the Glyphs tab once had — the
      // loader files it under Slots, where the glyph floors live now.
      presetRow("pan-3", "Glyph floors", { scope: "glyphs", order: 0 }),
    ],
  },
};

test("a panel's pick list is its own scope, minus what was put away", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: PANELS });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  await page.getByRole("button", { name: "No preset" }).click();

  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Speed first/ })).toBeVisible();
  // Another panel's preset is not this panel's business…
  await expect(menu.getByRole("menuitem", { name: /Glyph floors/ })).toHaveCount(0);
  // …and neither is a put-away one, until asked for.
  await expect(menu.getByRole("menuitem", { name: /Retired weights/ })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: /Show hidden \(1\)/ }).click();
  await expect(menu.getByRole("menuitem", { name: /Retired weights/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // The old-scope row lands on the tab that holds glyph floors today.
  await page.getByRole("tab", { name: "Slots & Glyphs", exact: true }).click();
  await page.getByRole("button", { name: "No preset" }).click();
  await expect(
    page.getByRole("menu").getByRole("menuitem", { name: /Glyph floors/ }),
  ).toBeVisible();
});

test("hiding a config from Manage puts it away without losing it", async ({ page }) => {
  const manage = await openManage(page);
  // A ROW is the innermost box that both names the config and carries its own
  // controls — the list around it names every config, the name box inside it
  // carries no controls.
  const rowOf = (name: string) =>
    manage
      .locator(".MuiStack-root")
      .filter({ hasText: name })
      .filter({ has: page.getByRole("button", { name: "Move up" }) })
      .last();

  await rowOf("Arena Kael").getByRole("button", { name: "Hide" }).click();
  // It stays in Manage — put away, and marked as such (the crossed-eye
  // mark, which carries the word as its accessible name).
  await expect(rowOf("Arena Kael").getByRole("img", { name: "hidden" })).toBeVisible();
  await expect(rowOf("Arena Kael").getByRole("button", { name: "Show" })).toBeVisible();

  const written = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_preset")
    .map((c) => ({ id: c.args.id, hidden: (c.args.preset as { hidden?: boolean }).hidden }));
  expect(written).toEqual([{ id: "cfg-a", hidden: true }]);
});
