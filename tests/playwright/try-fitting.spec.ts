/**
 * Try-fitting a build on the champion's in-game FITTING ROOM.
 *
 * The point of the feature, and so of these tests: try-fitting is NOT equipping.
 * It hangs the build on the game's own rack so the game can show its numbers
 * for it — no gear moves, nothing is taken off another champion, and the rack's
 * own Equip button stays the user's to press in game. That is why this flow has
 * no preview/confirm step, unlike `Equip` right beside it.
 *
 * What these pin:
 *
 *  - The button sits beside Equip on a ranked build, and is absent on the
 *    current-gear row (she is already wearing that — there is nothing to fit).
 *  - It runs straight through: one `try_fitting` call, no confirm dialog.
 *  - A full rack says so; a PARTIAL rack says how many landed, because the
 *    game's stat panel looks equally authoritative either way and only this
 *    line distinguishes them.
 *  - A piece the game refused is named with its reason rather than swallowed.
 *  - The dialog never claims anything was equipped.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, fails, mockTauri, readInvokeLog } from "./tauri-mock";

/** Three pieces so "some landed, some did not" is expressible. */
const PIECES = [901, 902, 903];

/** A finished run for Kael whose top build names real pieces — the button only
 *  appears for a build that has some. */
const RUN = {
  championId: 60,
  builds: [
    {
      score: 0.9,
      totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
      piece_ids: PIECES,
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  complete: true,
  settings: { ehpPriority: 100 },
  finishedMs: 1,
};

function capturedStore() {
  const dump = { ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>) };
  dump.bonuses = {
    heroes: {
      "60": {
        base: { Health: 15_000, Attack: 1_000, Defence: 1_000, Speed: 100 },
        total: {},
        artifacts: {},
      },
    },
  };
  dump.runs = { 60: RUN };
  return dump;
}

async function openResults(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: capturedStore(), ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
}

const tryFitButton = (page: Page) => page.getByRole("button", { name: "Try on", exact: true });

test("it sits beside Equip on a ranked build", async ({ page }) => {
  await openResults(page);
  await expect(tryFitButton(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toBeVisible();
});

test("the current-gear row offers neither — she already wears it", async ({ page }) => {
  await openResults(page);
  await page.getByRole("rowgroup").last().getByRole("row").first().click();
  // The worn gear's row is the open one.
  await expect(page.getByRole("rowgroup").last().getByRole("row").first()).toHaveClass(
    /Mui-selected/,
  );
  await expect(tryFitButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Equip", exact: true })).toHaveCount(0);
});

test("it runs straight through — no confirm, one call, the build as asked", async ({ page }) => {
  await openResults(page);
  await tryFitButton(page).click();
  // Nothing to approve: the rack changes no account state, so a confirm step
  // here would be ceremony over a preview.
  await expect(page.getByRole("button", { name: /^(Apply|Confirm)$/ })).toHaveCount(0);
  await expect(page.getByText(/in the Fitting Room/)).toBeVisible();

  const calls = (await readInvokeLog(page)).filter((c) => c.command === "try_fitting");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toMatchObject({ heroId: 60, ids: PIECES });
  // The champion's OWN gear rides along so the rack can leave those slots
  // clear rather than re-hanging what she already wears.
  expect(calls[0].args).toHaveProperty("worn");
});

test("a full rack says so, and never claims anything was equipped", async ({ page }) => {
  await openResults(page);
  await tryFitButton(page).click();
  await expect(page.getByText(`All ${PIECES.length} pieces are in the Fitting Room`)).toBeVisible();
  // The distinction the whole feature rests on.
  await expect(page.getByText(/Nothing is equipped yet/)).toBeVisible();
});

test("a PARTIAL rack says how many landed — the stat panel cannot", async ({ page }) => {
  await openResults(page, {
    try_fitting: {
      heroId: 60,
      staged: [901],
      kept: [],
      skipped: [
        {
          artifactId: 902,
          // A bridge refusal rides inside a message, its own text as evidence.
          reason: {
            key: "backend.gameRefused",
            params: { error: "this accessory belongs to another faction" },
          },
        },
      ],
      openedCheckroom: true,
      closedPresetManager: false,
    },
  });
  await tryFitButton(page).click();
  // The count is the honest part: the game's Total Stats will show a
  // confident-looking sheet for one piece just as it would for three.
  await expect(page.getByText(`1 of ${PIECES.length} pieces is in the Fitting Room`)).toBeVisible();
  // And the refusal is named, with the game's own reason.
  await expect(page.getByText(/another faction/)).toBeVisible();
});

test("gear she already wears is KEPT off the rack, and that is not a shortfall", async ({
  page,
}) => {
  // The user's own correction, from a live rack: staging a piece
  // the champion is already wearing fills a slot for nothing. Leaving it clear
  // is strictly better — her real piece shows through, so the rack reads as
  // "what this build would CHANGE".
  await openResults(page, {
    try_fitting: {
      heroId: 60,
      staged: [903],
      kept: [901, 902],
      skipped: [],
      openedCheckroom: true,
      closedPresetManager: false,
    },
  });
  await tryFitButton(page).click();
  // 1 staged + 2 kept = the whole build, so this must NOT read as a partial
  // rack — the wording turns on staged + kept, never on staged alone.
  await expect(page.getByText(/1 new piece in the Fitting Room/)).toBeVisible();
  await expect(page.getByText(/2 already worn/)).toBeVisible();
  await expect(page.getByText(/of \d+ pieces are in the Fitting Room/)).toHaveCount(0);
});

test("a failure is reported rather than looking like success", async ({ page }) => {
  await openResults(page, {
    try_fitting: fails("open the champion screen in game first"),
  });
  await tryFitButton(page).click();
  await expect(page.getByText(/open the champion screen in game first/)).toBeVisible();
});
