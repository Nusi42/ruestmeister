/**
 * A NEWER VERSION OF THE APP (`src/updates.tsx`): offered on Home and in the
 * header, put off or skipped, installed on a press and never while a run is
 * going on. The backend is the mock's: nothing is fetched or installed.
 */
import { expect, test, type Page } from "./fixtures";
import { defaultConfigForTest, fails, mockTauri, readInvokeLog } from "./tauri-mock";

const NEWER = {
  version: "9.1.0",
  notes:
    "## v9.1.0 — 2030-01-01\nEnglish:\n- **New: A thing.** It does this.\n\nDeutsch:\n- **Neu: Ein Ding.** Es tut das.\n",
};
const calls = async (page: Page, name: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === name).length;
const card = (page: Page) => page.getByText("Rüstmeister 9.1.0 is out", { exact: true });
const pill = (page: Page) => page.getByRole("button", { name: "Update", exact: true });

test("offered on Home with its notes, installed on a press", async ({ page }) => {
  await mockTauri(page, { overrides: { update_check: NEWER, update_download: null } });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await expect(page.getByText("New: A thing.")).toBeVisible();
  // The reader's language alone.
  await expect(page.getByText("Neu: Ein Ding.")).toHaveCount(0);
  expect(await calls(page, "update_download")).toBe(0);
  await page.getByRole("button", { name: "Install and restart" }).click();
  await expect.poll(() => calls(page, "update_install")).toBe(1);
  expect(await calls(page, "update_download")).toBe(1);
});

test("the newest version says nothing; Settings answers a press", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect.poll(() => calls(page, "update_check")).toBeGreaterThan(0);
  await expect(pill(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText("You have the newest version.")).toBeVisible();
});

test("put off, it is quiet; Settings still shows it", async ({ page }) => {
  await mockTauri(page, { overrides: { update_check: NEWER } });
  await page.goto("/");
  await expect(pill(page)).toBeVisible();
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(pill(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Version 9.1.0 is out.")).toBeVisible();
});

test("skipped, it is kept in the settings and not offered at the next start", async ({ page }) => {
  await mockTauri(page, { overrides: { update_check: NEWER } });
  await page.goto("/");
  await page.getByRole("button", { name: "Skip this version" }).click();
  await expect(card(page)).toHaveCount(0);
  const wrote = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1);
  expect((wrote!.args.config as { updates: { skipped: string } }).updates.skipped).toBe("9.1.0");

  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      update_check: NEWER,
      get_config: { ...config, updates: { check: true, skipped: "9.1.0" } },
    },
  });
  await page.goto("/");
  await expect.poll(() => calls(page, "update_check")).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("switched off, the app does not ask on its own", async ({ page }) => {
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      update_check: NEWER,
      get_config: { ...config, updates: { check: false, skipped: "" } },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Not checked yet.")).toBeVisible();
  expect(await calls(page, "update_check")).toBe(0);
});

test("a download that fails says so and can be tried again", async ({ page }) => {
  await mockTauri(page, {
    overrides: { update_check: NEWER, update_download: fails("no connection") },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Install and restart" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: "Install and restart" })).toBeEnabled();
  expect(await calls(page, "update_install")).toBe(0);
});

const unit = (id: number, player: boolean) => ({
  slot: id,
  id,
  name: player ? "Lady Mikage" : "Mountain King",
  short_name: null,
  type_id: player ? 8250 : 4270,
  level: 60,
  grade: 6,
  ascension: 0,
  owner_id: player ? 0 : 1,
  hp: 10_000,
  damage_taken: 0,
  turn_count: 0,
  turn_meter: 0,
  stats: { Health: 10_000, Speed: 150 },
  base_stats: {},
  skills: [],
  kit_skill_ids: [],
  status: [],
  effects: [],
  relic_type: 0,
  empower_level: 0,
  blessing_id: 0,
});

test("while the app plays a battle the install waits, and goes on when it stops", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      update_check: NEWER,
      update_download: null,
      battle_state: {
        in_battle: true,
        current_round: 1,
        current_turn: 2,
        active_hero_id: 5,
        active_hero_owner_id: 1,
        teams: [
          { index: 0, is_player: true, units: [unit(1, true)] },
          { index: 1, is_player: false, units: [unit(5, false)] },
        ],
      },
      battle_hud_input: { open: true, waiting: false, auto: false },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "Let Best move play the rest", exact: true }).click();
  // The header's button leads back to Home.
  await pill(page).click();
  await page.getByRole("button", { name: "Install and restart" }).click();
  await expect(page.getByText(/^The new version is ready\./)).toBeVisible();
  expect(await calls(page, "update_install")).toBe(0);

  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "Play the turns yourself", exact: true }).click();
  await expect.poll(() => calls(page, "update_install")).toBe(1);
});
