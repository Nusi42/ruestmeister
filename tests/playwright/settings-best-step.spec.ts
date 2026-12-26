/**
 * Settings › BEST step: the board model's weights, learned from the recorded
 * battles, each said in words; a number entered by hand replaces the learned
 * one and is saved, and "Use the learned weight" takes it back.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import type { Page } from "@playwright/test";
import { openSettingsTab } from "./nav";

const side = (hp: number, buffs: number) => ({
  alive: 1,
  hp,
  tm: 0.5,
  buffs,
  debuffs: 0,
  cc: 0,
  ready: 0.5,
});
/** PvE battles (no stage the corpus places) won where the enemy carried few buffs, lost where it carried many. */
const OBSERVATIONS = Array.from({ length: 12 }, (_, i) => {
  const won = i % 2 === 0;
  return {
    key: `f${i}`,
    stageId: 0,
    startedMs: Date.now() - i * 3_600_000,
    victory: won,
    boards: [{ ours: side(0.8, 1), theirs: side(0.5, won ? 0 : 3), round: 1 }],
  };
});

const card = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Best move", { exact: true }) })
    .first();
/** The board's weights: a card of their own beside Best move. */
const boardCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Best move: fastest win", { exact: true }) })
    .first();
/** A row of Best move: the label's text, up to the row that holds its field. */
const row = (page: Page, label: string) =>
  card(page).getByText(label, { exact: true }).locator("xpath=../..");
/** A weight's row, the same way. */
const boardRow = (page: Page, label: string) =>
  boardCard(page).getByText(label, { exact: true }).locator("xpath=../..");

async function lastWeights(page: Page) {
  const wrote = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1);
  return (wrote?.args.config as { battle_model?: { weights?: Record<string, number> } })
    ?.battle_model?.weights;
}

test("the weights are learned and said in words, and one set by hand is saved", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { board_observations: OBSERVATIONS } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");

  // One kind of battle: no tabs.
  await expect(
    boardCard(page).getByText("Learned from 12 recorded PvE battles", { exact: false }),
  ).toBeVisible();
  await expect(boardCard(page).getByRole("tab")).toHaveCount(0);
  await expect(boardCard(page).getByText("Waves cleared", { exact: true })).toBeVisible();
  // Every weight says what it measures behind its (i).
  await boardCard(page)
    .locator("div")
    .filter({ hasText: /^Enemy HP left$/ })
    .last()
    .locator("svg")
    .hover();
  await expect(
    page.getByRole("tooltip").getByText("Average HP left per enemy. A dead one counts zero."),
  ).toBeVisible();
  // Lost where the enemy carried buffs: their buffs count against you.
  await expect(
    boardRow(page, "Enemy buffs").getByRole("img", { name: /against you/i }),
  ).toBeVisible();

  const field = boardRow(page, "Enemy buffs").getByRole("spinbutton");
  await field.fill("2");
  await field.press("Enter");
  await expect.poll(async () => (await lastWeights(page))?.["pve.theirs.buffs"]).toBe(2);
  await expect(
    boardRow(page, "Enemy buffs").getByText("Set by hand", { exact: true }),
  ).toBeVisible();
  await expect(boardRow(page, "Enemy buffs").getByRole("img", { name: /for you/i })).toBeVisible();

  await boardRow(page, "Enemy buffs")
    .getByRole("button", { name: "Use the learned weight" })
    .click();
  await expect.poll(async () => (await lastWeights(page))?.["pve.theirs.buffs"]).toBeUndefined();
  await expect(boardRow(page, "Enemy buffs").getByText("Set by hand", { exact: true })).toHaveCount(
    0,
  );
});

// BEST MOVE'S WAYS TO LOOK FOR DAMAGE
// (`src/bestSetups.ts`): one column each. The two that ship can't be edited;
// "Add a copy" adds the user's own, edited, picked, kept out of the menu and
// removed. The time per turn of every other aim stands above the table.
type Setup = { id: string; name: string; budget_ms: number; damage: Record<string, unknown> };
type Model = { setups: Setup[]; setup: string; hidden_setups: string[]; pve_budget_ms: number };
const lastModel = async (page: Page) => {
  const wrote = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1);
  return (wrote?.args.config as { battle_model?: Model } | undefined)?.battle_model;
};
/** A row of the table, by its label. */
const tableRow = (page: Page, label: string) =>
  card(page)
    .getByRole("row")
    .filter({ has: page.getByText(label, { exact: true }) });
/** The field of the user's own column: the third, after the two shipped. */
const own = (page: Page, label: string) => tableRow(page, label).getByRole("spinbutton").nth(2);

test("BEST's ways to look for damage: the shipped ones are fixed, a copy is the user's", async ({
  page,
}) => {
  // A long walk through every field: past the default under a full run.
  test.slow();
  await mockTauri(page, { overrides: { board_observations: OBSERVATIONS } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");
  await expect(tableRow(page, "Least depth").getByRole("spinbutton").first()).toBeDisabled();

  // Every other aim's time per turn, in seconds, from 3 s to 120 s — its
  // hover says the bounds as numbers, never as "{min}".
  await card(page)
    .getByText("Time per turn in PvE", { exact: true })
    .locator("xpath=..")
    .getByTestId("info-tip")
    .hover();
  await expect(page.getByRole("tooltip")).toContainText("From 3 to 120 seconds.");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  // The look for damage has a time of its own.
  await tableRow(page, "Time per turn").getByText("Time per turn", { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("aims for the most damage");
  await page.mouse.move(0, 0);
  const other = card(page).getByRole("spinbutton").first();
  await other.fill("45");
  await other.press("Enter");
  await expect.poll(async () => (await lastModel(page))?.pve_budget_ms).toBe(45_000);

  await card(page).getByRole("button", { name: "Add a copy" }).click();
  // A rolled name, never a numbered one.
  await expect.poll(async () => (await lastModel(page))?.setups[0]?.name ?? "").toMatch(/\S/);
  const mine = async () => (await lastModel(page))?.setups[0];
  expect((await mine())!.name).not.toMatch(/^Mine \d+$/);
  // The one name field: focused, its die rolls another name for the copy.
  const field = card(page).getByRole("textbox", { name: "Name", exact: true }).last();
  const rolled = await field.inputValue();
  await field.focus();
  await card(page).getByRole("button", { name: "Suggest another name" }).click();
  await expect.poll(async () => (await mine())?.name).not.toBe(rolled);
  const mineName = (await mine())!.name;
  const damage = async () => (await mine())?.damage;
  const type = async (label: string, value: string) => {
    await own(page, label).fill(value);
    await own(page, label).press("Enter");
  };

  await type("Time per turn", "500");
  await expect.poll(async () => (await mine())?.budget_ms).toBe(120_000);
  // The least depth stops at 15: each level costs about four times the last.
  await type("Least depth", "20");
  await expect.poll(async () => (await damage())?.min_depth).toBe(15);
  await type("Most depth", "4");
  await expect.poll(async () => (await damage())?.max_depth).toBe(4);
  // Emptied, the most depth goes as deep as the time allows.
  await type("Most depth", "");
  await expect.poll(async () => (await damage())?.max_depth).toBe(0);
  await type("Casts per search", "3");
  await expect.poll(async () => (await damage())?.follow).toBe(3);
  // From the end: all but that many of the line.
  await tableRow(page, "Casts per search").getByRole("combobox").nth(2).click();
  await page.getByRole("option", { name: "from the end" }).click();
  await expect.poll(async () => (await damage())?.follow_from_end).toBe(true);
  // Not ranked by the damage dealt, nothing is skipped: the field is dead.
  await expect(own(page, "Skip hopeless casts")).toBeDisabled();
  await tableRow(page, "Rank by").getByRole("combobox").nth(2).click();
  await page.getByRole("option", { name: "Damage dealt" }).click();
  await expect.poll(async () => (await damage())?.score).toBe("dealt");
  // A number turns the skipping on, with that margin; empty turns it off.
  await type("Skip hopeless casts", "1.5");
  await expect.poll(async () => (await damage())?.slack).toBe(1.5);
  expect((await damage())?.cut).toBe(true);
  await type("Skip hopeless casts", "");
  await expect.poll(async () => (await damage())?.cut).toBe(false);
  // Nothing to look further with: how far is dead.
  await tableRow(page, "Look further with").getByRole("combobox").nth(2).click();
  await page.getByRole("option", { name: "Nothing" }).click();
  await expect.poll(async () => (await damage())?.leaf).toBe("none");
  await expect(own(page, "Look further by")).toBeDisabled();

  // Picked: Best move plays by it, app-wide.
  await row(page, "Best move plays by").getByRole("combobox").click();
  await page.getByRole("option", { name: mineName, exact: true }).click();
  await expect.poll(async () => (await lastModel(page))?.setup).toBe((await mine())?.id);
  // A shipped one kept out of the brain button's menu.
  await tableRow(page, "In the menu").getByRole("switch").first().click();
  await expect.poll(async () => (await lastModel(page))?.hidden_setups).toEqual(["shipped:quick"]);
  // Removed, the shipped default is in use again.
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect.poll(async () => (await lastModel(page))?.setups.length).toBe(0);
});
