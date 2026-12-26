/**
 * "REMOVE ALL" beside an Add button for champions: a
 * team's Reserves card takes every reserve off the team after asking with
 * the count (saved gear goes with them), a locked team refuses it, and a
 * Live Arena role empties its own list. Read back from `store_save_teams`.
 */
import { acceptConfirm, confirmDialog, declineConfirm } from "./confirm";
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";

/** Kael and Athel plus five more: seven members, five fielded, two reserves. */
const EXTRA = [62, 63, 64, 65, 66].map((id) => ({ id, typeId: 2000 + id, name: `Extra${id}` }));
const SEVEN = [60, 61, ...EXTRA.map((c) => c.id)];

async function open(page: Page, team: Record<string, unknown>) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: storeWithTeams({ t1: team }, { champions: EXTRA }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
}

async function lastTeam(page: Page) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  return (
    calls.at(-1)?.args?.teams as {
      teams: Record<
        string,
        {
          order: number[];
          entries: Record<string, unknown>;
          battle: { live: { roles: { champs: number[] }[] } };
        }
      >;
    }
  )?.teams.t1;
}

const reserves = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Reserves", { exact: true }) })
    .last();

test("Remove all on the Reserves card asks with the count and keeps the fielded", async ({
  page,
}) => {
  await open(page, teamOf(SEVEN, { name: "Seven" }));
  const button = reserves(page).getByRole("button", { name: "Remove all" });
  await expect(button).toBeEnabled();

  await button.click();
  const dialog = confirmDialog(page);
  await expect(dialog).toContainText("Remove all 2 reserves from Seven?");
  await expect(dialog).toContainText("Their saved gear is forgotten.");
  await declineConfirm(page);
  expect(await lastTeam(page)).toBeUndefined();

  await button.click();
  await acceptConfirm(page, "Remove");
  await expect.poll(async () => (await lastTeam(page))?.order).toEqual(SEVEN.slice(0, 5));
  expect(Object.keys((await lastTeam(page))!.entries).sort()).toEqual(
    SEVEN.slice(0, 5).map(String).sort(),
  );
});

test("a locked team refuses Remove all", async ({ page }) => {
  await open(page, teamOf(SEVEN, { name: "Seven", locked: true }));
  await expect(reserves(page).getByRole("button", { name: "Remove all" })).toBeDisabled();
});

test("a Live Arena role empties its champions and the members stay", async ({ page }) => {
  await open(
    page,
    teamOf([60, 61], {
      name: "Live",
      battle: {
        place: { t: "liveArena" },
        live: { roles: [{ id: "r1", name: "Damage", champs: [60, 61] }] },
      },
    }),
  );
  const role = page.getByTestId("live-role").first();
  await role.getByRole("button", { name: "Remove all" }).click();
  await expect(confirmDialog(page)).toContainText("Remove all 2 champions?");
  await acceptConfirm(page, "Remove");
  await expect.poll(async () => (await lastTeam(page))?.battle.live.roles[0]?.champs).toEqual([]);
  expect((await lastTeam(page))!.order).toEqual([60, 61]);
});
