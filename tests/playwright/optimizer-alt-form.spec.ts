/**
 * Metamorph forms in the optimizer:
 *
 * - Switching forms changes the base stats, and that is what the Results
 *   table stands on: the SAME run's builds are re-derived on the toggled
 *   form's sheet (Rust-side, the search's own functions), and the reference
 *   row reads that sheet — the table adapts, nothing shouts. Without the
 *   other form's capture the run stays on its own sheet.
 * - Switching forms SWAPS the Damage skill pick rather than dropping it: a
 *   skill id belongs to one form's kit, so each form keeps its own pick and
 *   alt → base → alt gets the alt skill back.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** The metamorph-form button: ONE square glued to the champion picker, whose
 *  accessible name says which form is on — so "click it" is how you reach the
 *  other one (it used to be a two-button Base|Alt group
 *  that only existed for a Mythical, and re-flowed the bar when it appeared). */
function formButton(page: Page) {
  return page.getByRole("button", { name: /^(Base|Alt) form$/ });
}

/** Kael with BOTH forms captured: base HP 1000, alt HP 5000. */
function twoFormStore(extra: Record<string, unknown> = {}) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: {
      "60": {
        base: { Health: 1000 },
        total: { Health: 0 },
        artifacts: {},
        alt: { base: { Health: 5000 }, total: { Health: 0 }, artifacts: {} },
      },
    },
  };
  dump.ui = { lastChampionId: 60 };
  return { ...dump, ...extra };
}

/** An alt-form run: one build at 7000 HP. */
const ALT_RUN = {
  championId: 60,
  builds: [
    {
      score: 1,
      totals: [7000, 0, 0, 0, 0, 0, 0, 0],
      piece_ids: [],
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  damageRun: false,
  complete: true,
  stoppedConverged: false,
  currentDamage: null,
  currentScore: 0.5,
  settings: { form: 2, ehpPriority: 100 },
  finishedMs: 1,
  elapsedSeconds: 3,
  gearChangedMs: 1,
  poolPieces: 2,
};

async function openOptimizer(
  page: Page,
  store: Record<string, unknown>,
  more: Record<string, unknown> = {},
) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: store, ...more } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

test("the toggle re-derives the SAME run on the other form — builds and reference row", async ({
  page,
}) => {
  await openOptimizer(
    page,
    // The live settings ARE the run's — only the form will move.
    twoFormStore({ runs: { 60: ALT_RUN }, settings: { 60: ALT_RUN.settings } }),
    {
      // What the backend answers for "these builds on the base sheet".
      optimizer_retotal_builds: {
        builds: [{ ...ALT_RUN.builds[0], totals: [4000, 0, 0, 0, 0, 0, 0, 0] }],
        currentDamage: null,
      },
    },
  );
  await page.getByRole("tab", { name: /^Results/ }).click();
  // Alt form: the run as scored (7,000) beside the alt sheets (5,000).
  await expect(page.getByRole("cell", { name: "7,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "5,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "1,000" })).toHaveCount(0);

  // Toggle to Base: the same build re-derived on the base sheet (4,000) beside
  // the base sheets (1,000) — the table adapts, nothing shouts.
  await formButton(page).click();
  await expect(page.getByRole("cell", { name: "4,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "1,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "7,000" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "5,000" })).toHaveCount(0);
  // …asked of the backend with the run's builds on the toggled form. (The
  // run had no damage aim, so its Damage cells ask too, on each form: every
  // ask carries the one listed build and no other.)
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_retotal_builds");
  const toggled = asks.filter((c) => (c.args.settings as { form: number }).form === 1);
  expect(toggled.length).toBeGreaterThanOrEqual(1);
  for (const ask of asks) expect((ask.args.builds as unknown[]).length).toBe(1);
  // A form toggle alone is a VIEW, not a settings change — no "re-run to match".
  await expect(page.getByText(/settings changed since this run/)).toHaveCount(0);

  // …and back: the run's own numbers, at once.
  await formButton(page).click();
  await expect(page.getByRole("cell", { name: "7,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "5,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "4,000" })).toHaveCount(0);
});

test("without the other form's capture the run stays on its own sheet", async ({ page }) => {
  // The default mock answers the retotal as a missing capture does (an error).
  await openOptimizer(page, twoFormStore({ runs: { 60: ALT_RUN }, settings: { 60: { form: 2 } } }));
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByRole("cell", { name: "7,000" }).first()).toBeVisible();
  await formButton(page).click();
  // Still the run's numbers, on the run's sheet — never base sheets under
  // alt-form builds.
  await expect(page.getByRole("cell", { name: "7,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "5,000" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "1,000" })).toHaveCount(0);
});

test("switching forms swaps the skill pick — and alt gets its own back", async ({ page }) => {
  await openOptimizer(
    page,
    twoFormStore({
      settings: {
        60: { form: 2, damage: { priority: 100, skillTypeId: 777 } },
      },
    }),
  );
  const savedSettings = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "store_save_settings" && c.args.championId === 60)
      .map(
        (c) =>
          c.args.settings as {
            form: number;
            damage: { skillTypeId: number | null };
          },
      )
      .at(-1);

  await formButton(page).click();
  await expect.poll(savedSettings).toMatchObject({ form: 1, damage: { skillTypeId: null } });
  // …and the alt pick was REMEMBERED, per champion and form, in the UI memory.
  const ui = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_ui")
    .map(
      (c) =>
        c.args.ui as {
          formSkills?: Record<string, Record<string, number | null>>;
        },
    )
    .at(-1);
  expect(ui?.formSkills?.["60"]?.["2"]).toBe(777);

  await formButton(page).click();
  await expect.poll(savedSettings).toMatchObject({ form: 2, damage: { skillTypeId: 777 } });
});
