/**
 * The Gear pool is the team's THIRD shared card, with the same link the
 * Enemy card has: a linked member's card folds to the team's settings,
 * Team setup is where it is edited, and unlinking forks what she was
 * running into her own copy.
 */
import { expect, test, type Page } from "./fixtures";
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
      plan: null,
    },
  },
};

async function openOptimizer(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

async function pickTeam(page: Page) {
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
}

/** The Gear pool card's first switch — "Other champions' gear". */
const othersGear = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first()
    .getByRole("switch")
    .first();

async function openPoolFor(page: Page, name: "Kael" | "Athel") {
  const slots = page.getByRole("tab", { name: "Slots & Glyphs", exact: true });
  await slots.click();
  await page.locator("button[aria-pressed]").filter({ hasText: name }).first().click();
  await slots.click();
  await expect(unlinkPool(page).or(linkPool(page))).toBeVisible();
}

async function openTeamSetup(page: Page) {
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(othersGear(page)).toBeEnabled();
}

const unlinkPool = (page: Page) =>
  page.getByRole("button", { name: "Unlink Gear pool from the team" });
const linkPool = (page: Page) => page.getByRole("button", { name: "Link Gear pool to the team" });

/** A linked Gear pool card folds to one line — the card is the innermost
 *  Paper holding the link button. */
async function expectFolded(page: Page) {
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: unlinkPool(page) })
    .last();
  await expect(card.getByText("Uses the team's settings", { exact: true })).toBeVisible();
  await expect(card.getByRole("switch")).toHaveCount(0);
}

test("a linked member's Gear pool card folds to the team's settings", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openPoolFor(page, "Kael");
  await expectFolded(page);
  await openPoolFor(page, "Athel");
  await expectFolded(page);
});

test("unlinking keeps the pool she was running, then goes her own way", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openTeamSetup(page);
  const before = await othersGear(page).isChecked();
  await othersGear(page).click();
  const teamValue = !before;

  await openPoolFor(page, "Athel");
  await expectFolded(page);
  await unlinkPool(page).click();
  await expect(linkPool(page)).toBeVisible();
  await expect(othersGear(page)).toBeChecked({ checked: teamValue });
  await expect(othersGear(page)).toBeEnabled();

  // Separate documents from here, in both directions.
  await othersGear(page).click();
  await expect(othersGear(page)).toBeChecked({ checked: !teamValue });
  await openTeamSetup(page);
  await expect(othersGear(page)).toBeChecked({ checked: teamValue });

  // Kael is still linked, so she follows the team: unlinking her shows the
  // pool she was running.
  await openPoolFor(page, "Kael");
  await expectFolded(page);
  await unlinkPool(page).click();
  await expect(othersGear(page)).toBeChecked({ checked: teamValue });
});

/**
 * A team the user never gave a pool never takes the FACTORY one.
 *
 * `layScenarioOnPlan` writes all three shared slices off one settings
 * document, and the Enemy writers (the stage pick here, the archive seed)
 * hand it a document whose pool half they never touched — factory, when the
 * plan has none to seed it from, because nobody has put a member on screen
 * for `loadMemberDoc` to seed from. Writing that turned "not seeded yet:
 * every member keeps her own" into "the team shares the factory pool",
 * silently resetting the pool of every linked member who runs her own.
 */
test("aiming the enemy does not invent a shared pool", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  // Nobody on screen, so no member document is seeded and the plan's pool
  // stays null — the window the bug lived in.
  dump.ui = { lastChampionId: null };
  dump.teams = TEAMS;
  // Kael's OWN pool, deliberately not the factory's.
  dump.settings = { "60": { pool: { othersGear: false } } };
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeam(page);
  await page.getByRole("tab", { name: "Team", exact: true }).click();

  // Touch the ENEMY only — the card beside the pool, sharing its writer.
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await enemy.getByRole("button", { name: "Boss", exact: true }).click();

  // The enemy landed, and the pool did NOT become the factory's.
  await expect
    .poll(async () => {
      const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
      const last = writes[writes.length - 1];
      const teams = last?.args.teams as
        | { teams: Record<string, { plan?: { enemy?: unknown; pool?: { othersGear?: boolean } } }> }
        | undefined;
      const plan = teams?.teams.t1?.plan;
      if (plan?.enemy == null) return "no enemy";
      // Null (nothing shared yet) or the FIRST MEMBER's — never the factory's
      // `othersGear: true`, which is what the enemy writer used to hand over.
      return plan.pool == null ? "no pool" : `othersGear=${plan.pool.othersGear}`;
    })
    .toBe("othersGear=false");
});
