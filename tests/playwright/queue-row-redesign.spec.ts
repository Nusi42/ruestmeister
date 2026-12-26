/**
 * The run queue's row, redesigned ("too small and
 * polluted"). What this pins:
 *
 *  - A NAME NEVER GROWS A ROW. A team name (user text of any length) ellipses
 *    on its one line; the facts beside it stay put and nothing wraps to a
 *    second line. Measured, not read: a long-named row is exactly as tall as
 *    a short-named one, and the card never scrolls sideways.
 *  - EQUIP is the row's one commit: a finished row with a winner opens the
 *    app's preview → confirm dialog with that build; a row that has not run
 *    keeps the press (the shape holds still) but it does nothing.
 *  - The equip dialog's TITLE ellipses too — a long team name used to run out
 *    past the paper and give the dialog a horizontal scrollbar.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const LONG = "The Clan Boss Ultra-Nightmare Unkillable Budget Team Of The Week (v3, final)";

function dump() {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.teams = {
    order: ["long", "short"],
    teams: {
      long: {
        name: LONG,
        color: "#4dd0c0",
        entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
        plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
      },
      short: {
        name: "CB",
        color: "#f0a24d",
        entries: { "61": { savedAt: 1, gear: {} } },
        plan: { members: [{ heroId: 61 }] },
      },
    },
  };
  d.optimizerQueue = {
    entries: [
      // Done, with a winner per member: the team's Equip has something to put on.
      {
        id: "a",
        kind: "team",
        state: "done",
        teamId: "long",
        reserves: true,
        members: { "60": "done", "61": "done" },
        outcomes: {
          "60": { score: 1200, base: 1000, builds: 1, finishedMs: 1, pieces: [9001] },
          "61": { score: 1030, base: 1000, builds: 1, finishedMs: 1, pieces: [9002] },
        },
      },
      // Waiting: nothing to equip yet.
      {
        id: "b",
        kind: "team",
        state: "waiting",
        teamId: "short",
        reserves: false,
        members: {},
        outcomes: {},
      },
      // A done single with its winner. FREE: the team above builds Kael, so a
      // reserving single of them would be built above with nothing to show.
      {
        id: "c",
        kind: "single",
        state: "done",
        heroId: 60,
        reserves: false,
        reserveTop: 0,
        outcome: { score: 1090, base: 1000, builds: 1, finishedMs: 1, pieces: [9001] },
      },
    ],
    reserved: { "a:60": [9001], "a:61": [9002] },
  };
  return d;
}

const card = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

async function openOptimizer(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

test("a long name ellipses on its line; the row is no taller and the card never scrolls sideways", async ({
  page,
}) => {
  await openOptimizer(page);
  const long = card(page).getByRole("button", { name: LONG });
  const short = card(page).getByRole("button", { name: "CB", exact: true });
  await expect(long).toBeVisible();
  // Ellipsed: the text is wider than the box it is shown in.
  const clipped = await long.evaluate((el) => {
    const t = el.querySelector("p, span") ?? el;
    return t.scrollWidth > t.clientWidth;
  });
  expect(clipped).toBe(true);
  // The name line is one line: the same height as a short name's.
  const [a, b] = await Promise.all([long.boundingBox(), short.boundingBox()]);
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  expect(a!.height).toBeCloseTo(b!.height, 0);
  // And nothing spilled past the card.
  const overflow = await card(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Equip opens the plan dialog for a finished row, and does nothing on one that has not run", async ({
  page,
}) => {
  await openOptimizer(page);
  const equips = card(page).getByRole("button", { name: /^Equip( team)?$/ });
  // Three rows, three presses — the slot is drawn in every state.
  await expect(equips).toHaveCount(3);

  // The waiting team's press is inert: no dialog.
  // Solo comes first, so the order is the waiting team, the done single, then
  // the done team of the gear group.
  await equips.nth(0).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The done single's opens the dialog on her.
  await equips.nth(1).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Equip Kael")).toBeVisible();
  await dialog
    .getByRole("button", { name: /Cancel|Close/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The done team's opens it on the whole team — and its long name stays on
  // one line inside the paper (it used to give the
  // dialog a horizontal scrollbar).
  await equips.nth(2).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const paper = page.getByRole("dialog").locator(".MuiPaper-root").first();
  const spill = await paper.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(spill).toBeLessThanOrEqual(0);
  const title = page.getByRole("dialog").getByText(/^◆? ?Equip team — /);
  await expect(title).toBeVisible();
});
