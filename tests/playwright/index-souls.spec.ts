/**
 * The Index page's Souls view: a **Souls** tile right
 * of Sort turns the Index into one line per champion the account holds a
 * soul for — a name strip over every soul held (one face per soul, never
 * folded) and every copy owned. The tile moves nothing as it is pressed, the
 * view buttons stay in place dimmed, and an account with no souls sees no
 * tile at all. Made-up ids throughout.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { afterCommand, distinctHeroes, heroRow, mockTauri, readInvokeLog } from "./tauri-mock";

/** Kael's kind (his copy is type 1001), and Siphi's, whom nobody owns. */
const KAEL = 1000;
const SIPHI = 7770;

const SHEET = {
  hp: 1000,
  atk: 100,
  def: 100,
  spd: 100,
  res: 30,
  acc: 0,
  critRate: 15,
  critDmg: 50,
  boss: false,
};

const soul = (baseTypeId: number, grade: number, count: number) => ({
  id: 10_000_000 + grade * 100_000 + 40_000 + baseTypeId,
  grade,
  rarity: 4,
  baseTypeId,
  count,
});

async function openIndex(page: Page, souls: unknown[], ticked: unknown = []) {
  const heroes = distinctHeroes();
  await mockTauri(page, {
    overrides: {
      ...heroes,
      hero_search: [
        ...(heroes.hero_search as unknown[]),
        heroRow(SIPHI, "Siphi the Lost Bride", "Undead Hordes", "magic", "legendary"),
      ],
      // Sheets, so the Index draws its view buttons (a list of faces alone has none).
      hero_stats: { 1001: SHEET, [SIPHI]: SHEET },
      stored_souls: souls,
      select_soul_in_game: null,
      set_souls_ticked_in_game: null,
      select_champ_to_awaken_in_game: null,
      souls_ticked_in_game: ticked,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Index", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
}

const box = async (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().boundingBox();

test("the Souls tile lists one line per champion with souls, and moves nothing", async ({
  page,
}) => {
  await openIndex(page, [soul(KAEL, 6, 2), soul(KAEL, 5, 1), soul(SIPHI, 3, 1)]);
  const tile = page.getByRole("button", { name: "Souls", exact: true });
  await expect(tile).toBeVisible();
  const sortBefore = await page.getByRole("button", { name: "Sort by" }).boundingBox();
  const tileBefore = await box(page, "Souls");

  await tile.click();
  const lines = page.locator("[data-soul-line]");
  await expect(lines).toHaveCount(2);
  await expect(page.getByText("2 champions")).toBeVisible();
  // The Soul Collection's order: the Legendary before the Rare.
  await expect(lines.nth(0)).toContainText("Siphi the Lost Bride");
  await expect(lines.nth(1)).toContainText("Kael");

  // Every soul its own face, highest first; his one copy beside them.
  const kael = page.locator(`[data-soul-line="${KAEL}"]`);
  await expect(kael.locator("[data-soul]")).toHaveCount(3);
  await expect(kael.locator("[data-soul]").first()).toHaveAttribute("data-soul", "6");
  await expect(kael.locator("[data-copies] [data-portrait]")).toHaveCount(1);
  // Siphi's soul has no champion to go to.
  await expect(page.locator(`[data-soul-line="${SIPHI}"]`)).toContainText("No copy");

  // A press never moves a control: the Sort chip and the tile hold still,
  // and the view buttons stay where they were, dimmed.
  expect(await page.getByRole("button", { name: "Sort by" }).boundingBox()).toEqual(sortBefore);
  expect(await box(page, "Souls")).toEqual(tileBefore);
  await expect(page.getByRole("button", { name: "Portraits only" })).toBeDisabled();

  // Off again: the Index as it was.
  await tile.click();
  await expect(lines).toHaveCount(0);
  await expect(page.getByText("3 champions")).toBeVisible();
});

test("an account without souls sees no Souls tile", async ({ page }) => {
  await openIndex(page, []);
  await expect(page.getByRole("button", { name: "Sort by" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Souls", exact: true })).toHaveCount(0);
});

test("the Souls filters narrow by soul grade, and Copies counts each kind's copies", async ({
  page,
}) => {
  await openIndex(page, [soul(KAEL, 6, 1), soul(SIPHI, 3, 1)]);

  // Copies, a filter of every champion list: Kael and Athel are one copy
  // each, Siphi is no copy at all and matches neither.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "One copy", exact: true }).click();
  await expect(page.getByText("2 of 3 champions")).toBeVisible();
  await page.getByRole("button", { name: "One copy", exact: true }).click();
  // No Souls section while the Souls view is off.
  await expect(page.getByRole("button", { name: "6★", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Souls", exact: true }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-soul-line]")).toHaveCount(1);
  await expect(page.locator(`[data-soul-line="${KAEL}"]`)).toBeVisible();
  await page.getByRole("button", { name: "Clear all", exact: true }).click();

  // Soul grade, a Souls-view order: the 6★ soul leads.
  await page.getByRole("button", { name: "Sort by" }).click();
  await page.getByRole("menuitem", { name: "Soul grade" }).click();
  await expect(page.locator("[data-soul-line]").first()).toContainText("Kael");
});

test("a line's menu ticks one of its souls in the game's Soul Collection", async ({ page }) => {
  await openIndex(page, [soul(KAEL, 6, 2), soul(KAEL, 5, 1)]);
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  await page
    .locator(`[data-soul-line="${KAEL}"]`)
    .click({ button: "right", position: { x: 300, y: 20 } });
  // One verb per grade held, never one per soul.
  await expect(page.getByRole("menuitem", { name: /Tick the .★ soul in the game/ })).toHaveCount(2);
  await page.getByRole("menuitem", { name: /Tick the 5★ soul in the game/ }).click();
  await expect(page.getByText("The game's Soul Collection has it ticked.")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "select_soul_in_game");
  expect(calls).toEqual([
    { command: "select_soul_in_game", args: { soulId: soul(KAEL, 5, 1).id, ticked: true } },
  ]);
});

test("a soul's menu is about that soul, a copy's is the champion menu, a line selects nothing", async ({
  page,
}) => {
  await openIndex(page, [soul(KAEL, 6, 2), soul(KAEL, 5, 1)]);
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  const line = page.locator(`[data-soul-line="${KAEL}"]`);

  // A click on a line opens nothing and ticks nothing.
  await line.click({ position: { x: 300, y: 20 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/selected$/)).toHaveCount(0);

  // A 5★ soul's menu: that soul's verb only, and the champion's skills.
  await line.locator('[data-soul="5"]').click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Tick the .★ soul in the game/ })).toHaveCount(1);
  await expect(page.getByRole("menuitem", { name: /Tick the 5★ soul/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Skills" })).toBeVisible();
  await page.keyboard.press("Escape");

  // His copy opens the app's own champion menu.
  await line.locator("[data-copies] [data-portrait]").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Optimize this champion" })).toBeVisible();
});

test("a click on a soul ticks it in the game's Soul Collection", async ({ page }) => {
  await openIndex(page, [soul(KAEL, 6, 2), soul(KAEL, 5, 1)]);
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  await page.locator(`[data-soul-line="${KAEL}"] [data-soul="5"]`).click();
  await expect(page.getByText("The game's Soul Collection has it ticked.")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "select_soul_in_game");
  expect(calls).toEqual([
    { command: "select_soul_in_game", args: { soulId: soul(KAEL, 5, 1).id, ticked: true } },
  ]);
});

test("a soul the game holds ticked wears the frame of a selected champion", async ({ page }) => {
  // Two 6★ souls, one of them ticked in the game's Soul Collection.
  await openIndex(
    page,
    [soul(KAEL, 6, 2), soul(KAEL, 5, 1)],
    [{ id: soul(KAEL, 6, 2).id, count: 1 }],
  );
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  const faces = page.locator(`[data-soul-line="${KAEL}"] [data-soul]`);
  await expect(faces.and(page.locator("[data-ticked]"))).toHaveCount(1);
  await expect(faces.first()).toHaveAttribute("data-ticked", "true");
  // Frame and tint, on this one alone.
  const look = (i: number) =>
    faces
      .nth(i)
      .locator(":scope > div")
      .first()
      .evaluate((e) => [getComputedStyle(e).borderTopColor, getComputedStyle(e).backgroundColor]);
  const clear = "rgba(0, 0, 0, 0)";
  expect(await look(0)).not.toContain(clear);
  expect(await look(1)).toEqual([clear, clear]);
});

test("of equal souls the one clicked wears the tick", async ({ page }) => {
  const id = soul(KAEL, 5, 3).id;
  await openIndex(
    page,
    [soul(KAEL, 6, 1), soul(KAEL, 5, 3)],
    afterCommand("select_soul_in_game", [], [{ id, count: 1 }]),
  );
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  const faces = page.locator(`[data-soul-line="${KAEL}"] [data-soul]`);
  await faces.nth(3).click();
  await expect(faces.nth(3)).toHaveAttribute("data-ticked", "true");
  await expect(faces.and(page.locator("[data-ticked]"))).toHaveCount(1);
  if (process.env.SOUL_SHOT) {
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: process.env.SOUL_SHOT });
  }
});

test("a click on a ticked soul unticks it; the others stay ticked", async ({ page }) => {
  // Two 6★ souls, one ticked; the 5★ one ticked too.
  await openIndex(
    page,
    [soul(KAEL, 6, 2), soul(KAEL, 5, 1)],
    [
      { id: soul(KAEL, 6, 2).id, count: 1 },
      { id: soul(KAEL, 5, 1).id, count: 1 },
    ],
  );
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  const faces = page.locator(`[data-soul-line="${KAEL}"] [data-soul]`);
  await expect(faces.and(page.locator("[data-ticked]"))).toHaveCount(2);

  // A 6★ soul is both: one more can be ticked, the ticked one unticked.
  await faces.first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Tick the 6★ soul/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Untick the 6★ soul/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.locator(`[data-soul-line="${KAEL}"] [data-soul="5"]`).click();
  await expect(page.getByText("Unticked in the game's Soul Collection.")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "select_soul_in_game");
  expect(calls).toEqual([
    { command: "select_soul_in_game", args: { soulId: soul(KAEL, 5, 1).id, ticked: false } },
  ]);
});

test("on the Souls view the selection verbs tick the souls shown in the game", async ({ page }) => {
  // Two 6★ souls, one of them ticked; one 5★ soul, unticked.
  await openIndex(
    page,
    [soul(KAEL, 6, 2), soul(KAEL, 5, 1)],
    [{ id: soul(KAEL, 6, 2).id, count: 1 }],
  );
  const by = page.getByRole("button", { name: "Select by team or tag" });
  const views = page.getByRole("button", { name: "Portraits only" });
  const viewsBefore = await views.boundingBox();
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  // Select by team or tag and Selected only have no meaning here: hidden in
  // place, so nothing beside them moves.
  await expect(by).toBeHidden();
  expect(await views.boundingBox()).toEqual(viewsBefore);
  await expect(page.getByText("1 selected")).toBeVisible();

  const log = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "set_souls_ticked_in_game")
      .map((c) => c.args);
  const six = soul(KAEL, 6, 2).id;
  const five = soul(KAEL, 5, 1).id;
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(page.getByText("Ticks set in the game's Soul Collection.")).toBeVisible();
  await page.getByRole("button", { name: "Invert selection", exact: true }).click();
  await page.getByRole("button", { name: "Clear selection", exact: true }).click();
  await expect.poll(log).toEqual([
    {
      targets: [
        { id: six, count: 2 },
        { id: five, count: 1 },
      ],
    },
    {
      targets: [
        { id: six, count: 1 },
        { id: five, count: 1 },
      ],
    },
    {
      targets: [
        { id: six, count: 0 },
        { id: five, count: 0 },
      ],
    },
  ]);
});

test("a click on a copy picks it on the Awaken tab of the Altar of Souls", async ({ page }) => {
  await openIndex(page, [soul(KAEL, 6, 1)]);
  await page.getByRole("button", { name: "Souls", exact: true }).click();
  const copy = page.locator(`[data-soul-line="${KAEL}"] [data-awaken-copy]`);
  const heroId = Number(await copy.getAttribute("data-awaken-copy"));
  await copy.click();
  await expect(page.getByText("Picked on the Awaken tab of the Altar of Souls.")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter(
    (c) => c.command === "select_champ_to_awaken_in_game",
  );
  expect(calls).toEqual([{ command: "select_champ_to_awaken_in_game", args: { heroId } }]);
});
