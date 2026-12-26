/**
 * "Equip the best build" starts OFF.
 *
 * A team run finishing used to write the winning gear onto every member by
 * itself. Equipping changes the account, and a whole team's gear is a lot to
 * move on a default nobody chose — so the switch is opt-in, like "Tag its
 * pieces" beside it. The reservation ledger is unaffected either way: the
 * winning pieces are still held back from the members after it.
 *
 * The stored-plan reading is the half that is easy to get wrong. It was
 * `p.autoEquip !== false`, which turns a plan that never mentions the field
 * into an equipping one; opt-in has to read `=== true`.
 *
 * "Save each best build as saved gear" is the same call made twice
 * and is covered here beside it: it too writes to the
 * account without being asked, so it too starts OFF and reads a stored plan
 * with `=== true`. It is INDEPENDENT of equipping — the snapshot records what
 * the run WON, whether or not the pieces were put on — so the two switches
 * are checked apart, never as one.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { pickTeamNamed } from "./picker";

/** A stored team of both fixture champions, with no plan of its own — so the
 *  Team setup tab materializes the default one. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
    }),
  },
};

async function openTeamSetup(page: Page, teams: unknown = TEAMS) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = teams;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  await pickTeamNamed(page, /CB team/);
  await page.getByRole("tab", { name: "Team" }).click();
}

/** The switch carries no accessible name of its own — it is the one in the
 *  row whose text says what it does, so the row is what we locate. */
const rowSwitch = (page: Page, label: string) =>
  page
    .locator("div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .last()
    .getByRole("switch");

const autoEquipSwitch = (page: Page) => rowSwitch(page, "Equip the best build");
const snapshotSwitch = (page: Page) => rowSwitch(page, "Save each best build as saved gear");

test("a fresh team plan does not equip until it is asked to", async ({ page }) => {
  await openTeamSetup(page);

  await expect(page.getByText("Equip the best build")).toBeVisible();
  await expect(autoEquipSwitch(page)).not.toBeChecked();

  // ...and it is still a working switch, not a disabled one.
  await autoEquipSwitch(page).check();
  await expect(autoEquipSwitch(page)).toBeChecked();
});

test("a stored plan that never mentions the field stays off", async ({ page }) => {
  const teams = structuredClone(TEAMS) as typeof TEAMS & {
    teams: { t1: { plan: unknown } };
  };
  // A plan written before the field existed: opt-in must read the ABSENCE as
  // off, where the old `!== false` reading turned it on.
  teams.teams.t1.plan = { members: [], reserveTop: 1 };
  await openTeamSetup(page, teams);

  await expect(autoEquipSwitch(page)).not.toBeChecked();
});

test("a stored plan that asked for it keeps it", async ({ page }) => {
  const teams = structuredClone(TEAMS) as typeof TEAMS & {
    teams: { t1: { plan: unknown } };
  };
  teams.teams.t1.plan = { members: [], reserveTop: 1, autoEquip: true };
  await openTeamSetup(page, teams);

  await expect(autoEquipSwitch(page)).toBeChecked();
});

test("the snapshot refresh does not write to the team until it is asked to", async ({ page }) => {
  await openTeamSetup(page);

  await expect(snapshotSwitch(page)).not.toBeChecked();

  await snapshotSwitch(page).check();
  await expect(snapshotSwitch(page)).toBeChecked();
  // Independent of equipping: asking for the snapshot never asks for the equip.
  await expect(autoEquipSwitch(page)).not.toBeChecked();
});

test("a stored plan that never mentions the snapshot field stays off", async ({ page }) => {
  const teams = structuredClone(TEAMS) as typeof TEAMS & {
    teams: { t1: { plan: unknown } };
  };
  // Written when the default was ON and `!== false` read the absence as on.
  teams.teams.t1.plan = { members: [], reserveTop: 1 };
  await openTeamSetup(page, teams);

  await expect(snapshotSwitch(page)).not.toBeChecked();
});

test("a stored plan that asked for the snapshot keeps it", async ({ page }) => {
  const teams = structuredClone(TEAMS) as typeof TEAMS & {
    teams: { t1: { plan: unknown } };
  };
  teams.teams.t1.plan = { members: [], reserveTop: 1, refreshSnapshot: true };
  await openTeamSetup(page, teams);

  await expect(snapshotSwitch(page)).toBeChecked();
  // ...and still without dragging the equip along.
  await expect(autoEquipSwitch(page)).not.toBeChecked();
});
