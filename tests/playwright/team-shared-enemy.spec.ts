/**
 * A team's shared Enemy and Aura cards are ONE document, not three that agree
 * at pick time.
 *
 * The plan holds one `enemy`/`context` pair and each member carries
 * `linkedEnemy` / `linkedAura`. The RUN always honoured that
 * (`mergeTeamSettings`, from the queue) — but the PANELS never did: a linked
 * member's Scenario tab rendered her own private document while the run used
 * the team's and threw the card away. The link's own tip said so out loud,
 * "this champion runs the team's Enemy, whatever this card says", which is a
 * card that cannot be trusted and an edit that vanishes.
 *
 * Three claims here:
 *
 *   1. A linked member RUNS the team's fight — the panels merge exactly as
 *      the run does; unlinking shows what she was running.
 *   2. A linked card is FOLDED on a champion's tab: no fields, only a line
 *      saying it uses the team's settings.
 *      One surface owns the shared fight — the Team setup tab — and an edit
 *      there reaches every linked member. A champion's own tab used to accept
 *      the edit and route it to the team, which read as editing HER card and
 *      silently re-aimed everyone else; worse, the panel Reset beside it took
 *      the same route and wiped the whole team's fight.
 *   3. Unlinking FORKS: she keeps what she was running as her own, her card
 *      becomes live, and further edits on either side stop reaching the
 *      other. Unlinking must never silently re-aim her at a stale private
 *      card.
 *
 * SPD is the axis under test for the reason it is elsewhere: it does not
 * scale with level, so the number typed is the number that shows.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { enemyCard, enemyField } from "./enemy-card";
import { fieldRow } from "./fieldRow";
import { acceptConfirm } from "./confirm";
import { subjectFrame, pickTeamNamed } from "./picker";

/** A stored team of both fixture champions — Kael (60) and Athel (61). */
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

/** Picks the saved team through the header's subject picker. */
async function pickTeam(page: Page) {
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
}

/** Put a champion on screen via the team bar's ordered chips, then open her
 *  Scenario tab. The chip is a toggle button carrying the name. */
async function openScenarioFor(page: Page, name: "Kael" | "Athel") {
  // The TAB first, then the chip. Coming from Team setup, the chip is the
  // team bar's own control and clicking it while that tab is up does not put
  // her scenario on screen — the panel bar never mounts, and the Reset this
  // spec reaches for resolves to nothing.
  const scenario = page.getByRole("tab", { name: "Scenario", exact: true });
  await scenario.click();
  await page.locator("button[aria-pressed]").filter({ hasText: name }).first().click();
  await scenario.click();
  await expect(unlinkEnemy(page).or(linkEnemy(page))).toBeVisible();
}

/** The card's SPD field, BY LABEL — never by position: the card's rows read
 *  in the enemy order now, and an index would quietly assert about RES. */
const spdField = (page: Page) => enemyField(page, "SPD");

async function setSpd(page: Page, value: string) {
  const spd = spdField(page);
  await spd.fill(value);
  await spd.blur();
}

/** Open the TEAM SETUP tab — the one surface that owns the shared fight, and
 *  so the only place a linked card can be edited. */
async function openTeamSetup(page: Page) {
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await expect(spdField(page)).toBeEnabled();
}

const unlinkEnemy = (page: Page) =>
  page.getByRole("button", { name: "Unlink Enemy from the team" });
const linkEnemy = (page: Page) => page.getByRole("button", { name: "Link Enemy to the team" });

/** A linked Enemy card folds to one line — the card is the innermost Paper
 *  holding the link button. */
async function expectFolded(page: Page) {
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: unlinkEnemy(page) })
    .last();
  await expect(card.getByText("Uses the team's settings", { exact: true })).toBeVisible();
  await expect(card.getByRole("spinbutton")).toHaveCount(0);
}

test("a linked member's Enemy card folds to the team's settings", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  // Both members start linked (`seedTeamMembers`), so the card is the team's
  // — folded: it is not hers to change.
  await openScenarioFor(page, "Kael");
  await expectFolded(page);
  await openScenarioFor(page, "Athel");
  await expectFolded(page);
});

test("a panel Reset on a linked member leaves the team's fight alone", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openTeamSetup(page);
  await setSpd(page, "211");

  // Reset clears the Scenario PANEL. The two linked cards are the team's, so
  // they are not the panel's to clear — the whole team's fight used to go
  // with them, from a button whose confirmation named one champion's panel.
  await openScenarioFor(page, "Kael");
  // The PANEL's Reset — the only button wearing the word: the whole-config
  // one is a row of the config menu.
  //
  // Matched on the button's TEXT, not its accessible name: it wears a
  // Tooltip, which names it "The Scenario panel back to defaults" and the
  // like — `name: "Reset"` does not find it.
  const resets = page.getByRole("button").filter({ hasText: /^Reset$/ });
  await expect(resets).toHaveCount(1);
  await resets.click();
  await acceptConfirm(page, "Reset");
  await expectFolded(page);

  await openTeamSetup(page);
  await expect(spdField(page)).toHaveValue("211");
});

test("the header Reset leaves the team's fight alone; the team's own Reset clears it", async ({
  page,
}) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openTeamSetup(page);
  await setSpd(page, "211");

  // The config menu's "Reset every tab" resets her panels; a linked card is
  // the team's and stays.
  await openScenarioFor(page, "Kael");
  const configMenu = () => page.getByRole("button", { name: /No config/ }).click();
  await configMenu();
  await page.getByRole("menuitem", { name: /Reset every tab/ }).click();
  await acceptConfirm(page, "Reset");
  await openTeamSetup(page);
  await expect(spdField(page)).toHaveValue("211");

  // "Reset the team" is what clears Team setup — for every member, and for
  // the Team setup tab itself.
  await openScenarioFor(page, "Kael");
  await configMenu();
  await page.getByRole("menuitem", { name: /Reset the team/ }).click();
  await acceptConfirm(page, "Reset");
  await openTeamSetup(page);
  await expect(spdField(page)).not.toHaveValue("211");
});

test("unlinking keeps the fight she was running, then goes her own way", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openTeamSetup(page);
  await setSpd(page, "150");

  // Unlink Athel. She KEEPS the 150 she was running — unlinking means "hold
  // what I have, privately", never "snap back to a stale private card" — and
  // her card comes alive, because it is hers now.
  await openScenarioFor(page, "Athel");
  await expectFolded(page);
  await unlinkEnemy(page).click();
  await expect(linkEnemy(page)).toBeVisible();
  await expect(spdField(page)).toHaveValue("150");
  await expect(spdField(page)).toBeEnabled();

  // From here the two are separate documents in both directions.
  await setSpd(page, "199");
  await openTeamSetup(page);
  await expect(spdField(page)).toHaveValue("150");

  await setSpd(page, "120");
  await openScenarioFor(page, "Athel");
  await expect(spdField(page)).toHaveValue("199");

  // Kael is still linked, so she follows the team to 120: unlinking her
  // shows the fight she was running.
  await openScenarioFor(page, "Kael");
  await expectFolded(page);
  await unlinkEnemy(page).click();
  await expect(spdField(page)).toHaveValue("120");
});

test("re-linking takes the team fight back", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);

  await openScenarioFor(page, "Athel");
  await unlinkEnemy(page).click();
  await setSpd(page, "55");

  await openTeamSetup(page);
  await setSpd(page, "188");

  // Linked again, the card folds and she runs the team's fight rather than
  // her own 55: unlinking once more keeps the 188 she was running.
  await openScenarioFor(page, "Athel");
  await expect(spdField(page)).toHaveValue("55");
  await linkEnemy(page).click();
  await expectFolded(page);
  await unlinkEnemy(page).click();
  await expect(spdField(page)).toHaveValue("188");
});

test("the effects picked on the team's enemy stay, whole on their row", async ({ page }) => {
  await openOptimizer(page);
  await pickTeam(page);
  await openTeamSetup(page);

  const effects = fieldRow(enemyCard(page), "Effects");
  await effects.getByRole("button", { name: "+ Add", exact: true }).click();
  await page.getByRole("button", { name: "Decrease ATK 50%" }).click();
  await page.getByRole("button", { name: "Decrease DEF 60%" }).click();
  await page.keyboard.press("Escape");

  // Whole names: two picks side by side used to cut each other to "D…".
  const cut = () =>
    effects.evaluate((row) =>
      [...row.querySelectorAll("*")]
        .filter((el) => getComputedStyle(el).textOverflow === "ellipsis")
        .filter((el) => el.scrollWidth > el.clientWidth)
        .map((el) => el.textContent),
    );
  await expect(effects.getByText("Decrease DEF")).toBeVisible();
  expect(await cut()).toEqual([]);

  // Leaving the card and coming back finds them, and a linked member runs
  // them: unlinked, she keeps what she was running.
  await openScenarioFor(page, "Athel");
  await openTeamSetup(page);
  await expect(effects.getByText("Decrease ATK")).toBeVisible();
  await expect(effects.getByText("Decrease DEF")).toBeVisible();
  await openScenarioFor(page, "Athel");
  await unlinkEnemy(page).click();
  await expect(effects.getByText("Decrease ATK")).toBeVisible();
  await expect(effects.getByText("Decrease DEF")).toBeVisible();
});
