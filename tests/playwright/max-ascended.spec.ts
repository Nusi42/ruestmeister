/**
 * The Scenario tab's "Level and ascension" switch:
 * the run scores the champion raised to max level, rank and ascension — her
 * top ascension's own sheet, its gear slots, its skills. Off by default, a
 * THEORYCRAFT while on, and the slot board opens what it unlocks. The mock's
 * Kael is level 60, rank 6, ascension 1: Amulet and Banner locked.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { fieldRow } from "./fieldRow";

async function openTab(page: Page, tab: string) {
  await page.getByRole("tab", { name: tab }).click();
  await layoutSettled(page);
}

function ownCard(page: Page) {
  return fieldRow(page, "Level and ascension");
}

/** Kael's type tops out at ascension 6 — what Rust reads off the hero data. */
const KAEL_TYPE = {
  "1001": {
    hp: 1,
    atk: 1,
    def: 1,
    spd: 1,
    res: 0,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
    topAscension: 6,
  },
};

test("Level and ascension reaches the scorer and opens the locked slots", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: KAEL_TYPE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  await openTab(page, "Slots");
  await expect(page.getByText("unlocks at ascension 6").first()).toBeVisible();

  await openTab(page, "Scenario");
  const card = ownCard(page);
  const flask = card.getByRole("img", { name: "theorycraft" }).first();
  // Stored "as she is": her own values, no flask.
  await expect(flask).toBeHidden();
  // Reset empties the fields: the top, which she is not at yet.
  await card.getByRole("button", { name: "Reset" }).click();
  await expect(flask).toBeVisible();
  await expect(card.getByRole("button", { name: "Reset" })).toBeDisabled();
  // The effect rows re-read with the champion raised.
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "optimizer_effect_rows" &&
          (c.args.settings as { maxAscended?: boolean } | undefined)?.maxAscended === true,
      ),
    )
    .toBe(true);

  await openTab(page, "Slots");
  await expect(page.getByText(/Unlocks at/)).toHaveCount(0);
});

test("typing one field keeps her own in the other two", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: KAEL_TYPE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await openTab(page, "Scenario");
  const card = ownCard(page);
  const [level, rank, ascension] = [0, 1, 2].map((i) => card.getByRole("spinbutton").nth(i));
  // Stored "as she is": the fields hold her own values.
  const ownRank = await rank.inputValue();
  const ownAscension = await ascension.inputValue();
  await level.fill("1");
  await level.blur();
  await expect(card.getByRole("img", { name: "theorycraft" }).first()).toBeVisible();
  await expect(rank).toHaveValue(ownRank);
  await expect(ascension).toHaveValue(ownAscension);
});

test("a champion already at the top wears no flask and no Reset", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  // Kael's type tops out at HER ascension (1): she is already at the top.
  const top = { "1001": { ...KAEL_TYPE["1001"], topAscension: 1 } };
  await mockTauri(page, { overrides: { hero_stats: top } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await openTab(page, "Scenario");
  const card = ownCard(page);
  // Empty like the top, her values in grey — not typed out.
  for (const i of [0, 1, 2]) await expect(card.getByRole("spinbutton").nth(i)).toHaveValue("");
  await expect(card.getByRole("button", { name: "Reset" })).toBeDisabled();
  await expect(card.getByRole("img", { name: "theorycraft" }).first()).toBeHidden();
  await expect(
    page.getByRole("tab", { name: "Scenario" }).getByRole("img", { name: "theorycraft" }),
  ).toBeHidden();
});
