/**
 * Where a team fights moves only through its own Where row (a team at
 * Live Arena fell back to Nowhere).
 *
 * A linked member's Enemy card is read-only, so a settings write made on her
 * tabs can never mean the team's enemy. Several of those writes were built
 * from her OWN copy of the setup, which still held the place it had when
 * she was last edited — and the write carried that place back onto the team.
 * Here her copy says Nowhere while the team fights in Live Arena, and a set
 * edit on her Sets tab must leave the team where it is.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { subjectFrame, pickTeamNamed } from "./picker";

const TEAMS = {
  order: ["t1"],
  teams: {
    t1: {
      id: "t1",
      name: "CB team",
      color: null,
      entries: { "60": { heroId: 60, pieces: {} }, "61": { heroId: 61, pieces: {} } },
      battle: { place: { t: "liveArena" }, plan: [] },
      plan: {
        members: [
          { heroId: 60, presetId: null, settings: null, linkedAura: true, linkedEnemy: true },
          {
            heroId: 61,
            presetId: null,
            // Her copy, last written while the team fought nowhere.
            settings: { ehpPriority: 100, form: 0, damage: { enemy: { place: null } } },
            linkedAura: true,
            linkedEnemy: true,
          },
        ],
        enemy: null,
        context: null,
        reserveTop: 1,
        autoEquip: false,
        tagId: null,
        autoTagOn: false,
        refreshSnapshot: false,
      },
    },
  },
};

test("a linked member's set edit leaves the team's place alone", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  await page.getByRole("button", { name: "Athel Athel", exact: true }).click();

  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await page.locator('button[value="1"]').first().click();
  const menu = page.getByRole("menuitem").filter({ hasText: /pieces/ });
  if ((await menu.count()) > 0) await menu.first().click();
  await expect(page.locator('button[value="1"]').first()).toContainText("required");

  // The set edit reached the team (her copy lives there)…
  const teamWrites = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "store_save_teams")
      .map(
        (c) =>
          (c.args.teams as { teams: Record<string, { battle?: { place?: unknown } }> }).teams.t1,
      );
  await expect.poll(async () => (await teamWrites()).length).toBeGreaterThan(0);
  // …and no write ever moved the team off Live Arena.
  for (const t1 of await teamWrites()) expect(t1.battle?.place).toEqual({ t: "liveArena" });
});
