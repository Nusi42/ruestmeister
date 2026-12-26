/**
 * Teams → Optimize lands on THAT team, whatever the Optimizer remembered
 * from the session before (the picked team showed for
 * a moment and the remembered one took its place).
 */
import { expect, test } from "./fixtures";
import { byArg, mockTauri, slow, storeWithTeams, teamOf } from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

test("Optimize on a team opens that team, not the one remembered from before", async ({ page }) => {
  const store = {
    ...storeWithTeams({
      before: teamOf([60, 61], { name: "Before" }),
      picked: teamOf([-2, 61, -3], {
        name: "Picked",
        absent: {
          "-2": { typeId: 7770, name: "Arbiter" },
          "-3": { typeId: 7780, name: "Duchess" },
        },
      }),
    }),
    ui: { lastChampionId: 60, lastTeamId: "before", lastTab: "stats" },
  };
  // The real store takes seconds on a big account; the mock answers at once.
  await mockTauri(page, { overrides: { store_get: slow(store, 1500) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Picked").first().click();
  await page.getByRole("button", { name: "Optimize", exact: true }).click();

  await expect(page.getByRole("button", { name: "Champion or team" })).toContainText("Picked");
  await page.clock.runFor(4000);
  await expect(page.getByRole("button", { name: "Champion or team" })).toContainText("Picked");
});

test("the team picker draws a member who is not on this account", async ({ page }) => {
  const store = storeWithTeams({
    lent: teamOf([-2, 61], {
      name: "Lent",
      absent: { "-2": { typeId: 7770, name: "Arbiter" } },
    }),
  });
  await mockTauri(page, { overrides: { store_get: store } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "Champion or team" }).click();
  await page.getByRole("dialog").getByRole("tab", { name: "Team", exact: true }).click();
  // Her face, by name — not the ghost of a champion who left.
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Lent").first()).toBeVisible();
  await expect(
    dialog
      .getByRole("img", { name: /Arbiter/ })
      .or(dialog.getByText("Ar"))
      .first(),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/absent-picker.png" });
});

test("on an account that is not the default one, the jump still lands on the picked team", async ({
  page,
}) => {
  // The Optimizer's first load used to ask for the DEFAULT account while the
  // app was viewing another; the viewed account's answer then read as an
  // account switch, which dropped the team just jumped to and restored that
  // account's remembered one.
  const first = storeWithTeams({ other: teamOf([60, 61], { name: "First account team" }) });
  const second = {
    ...storeWithTeams({
      before: teamOf([60, 61], { name: "Before" }),
      picked: teamOf([61, 60], { name: "Picked" }),
    }),
    accountId: "test-social-2",
    label: "Second",
    ui: { lastChampionId: 60, lastTeamId: "before", lastTab: "stats" },
  };
  await mockTauri(page, {
    overrides: {
      store_accounts: [
        {
          account_id: "test-social-1",
          label: "Test Account",
          last_sync_ms: 1,
          artifacts: 3,
          champions: 2,
        },
        {
          account_id: "test-social-2",
          label: "Second",
          last_sync_ms: 1,
          artifacts: 3,
          champions: 2,
        },
      ],
      // No id = the default (first) account, as the real store answers.
      store_get: byArg("accountId", {
        undefined: first,
        null: first,
        "test-social-1": first,
        "test-social-2": second,
      }),
    },
  });
  await page.goto("/");
  // View the account the game is NOT on, through the header's switcher.
  await page.getByRole("button", { name: "Test Account" }).click();
  await page.getByRole("menuitem", { name: /Second/ }).click();
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Picked").first().click();
  await page.getByRole("button", { name: "Optimize", exact: true }).click();

  const subject = page.getByRole("button", { name: "Champion or team" });
  await expect(subject).toContainText("Picked");
  await page.clock.runFor(2000);
  await expect(subject).toContainText("Picked");
});
