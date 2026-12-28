/**
 * The Optimizer's SUBJECT BAR keeps one geometry, and its member chips name
 * champions the way the game does.
 *
 * What this file used to also pin — "detach", a control that copied a saved
 * team's champions into an unnamed one — went with the header's rework:
 * the three pickers became one dialog, and the act
 * that control offered is what editing a named team's membership already
 * does on its own.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { subjectFrame, pickTeamNamed } from "./picker";

/** A stored team of BOTH fixture champions — a line-up worth keeping. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
    }),
  },
};

async function openOptimizer(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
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

/**
 * The subject control is a FIXED slot (still the rule
 * for the merged control at `CONTROLS.slots.optimizerSubject`). Its label is
 * the subject's own name, so left to size itself it measured 85px on a
 * two-letter team and 326px on a long one — and every control to its right
 * moved by the difference each time the subject changed.
 */
const teamPicker = (page: Page) => subjectFrame(page);

test("the subject picker keeps one width whatever the subject is called", async ({ page }) => {
  await openOptimizer(page);

  // The WHOLE control, opener and face strip together: the two are siblings
  // inside one fixed frame, and a team arriving hands part of that frame to
  // the faces. What must not move is the frame — and everything right of it.
  const single = (await teamPicker(page).boundingBox())!.width;
  const configX = async () =>
    Math.round(
      (await page
        .getByRole("button", { name: /No config/ })
        .first()
        .boundingBox())!.x,
    );
  const before = await configX();

  await pickTeam(page);

  // A team's own name renders in the SAME box — and the control to its right
  // has not moved, which is what the fixed width is for.
  expect((await teamPicker(page).boundingBox())!.width).toBe(single);
  expect(await configX()).toBe(before);
});

/**
 * Member chips carry the game's SHORT name. The lane
 * holds up to six of them, and the full name spends its width on a title the
 * avatar beside it already carries — "Hierophant Lazarius" against "Lazarius".
 */
test("member chips name champions by their short name", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      // The corpus distinguishes the two: a chip that shows the full name
      // would read "Hierophant Kael" here.
      hero_search: [
        {
          id: 1001,
          name: "Hierophant Kael",
          shortName: "Kael",
          faction: "Dark Elves",
          affinity: "magic",
          rarity: "rare",
        },
        {
          id: 1022,
          name: "Sacred Athel",
          shortName: "Athel",
          faction: "Banner Lords",
          affinity: "force",
          rarity: "rare",
        },
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeam(page);

  // The chips are the team lane's toggle buttons.
  const chips = page
    .locator("button[aria-pressed]")
    .filter({ hasText: /Kael|Athel|Hierophant|Sacred/ });
  await expect(chips.first()).toBeVisible();
  const labels = (await chips.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  expect(labels.join(" | ")).toMatch(/Kael/);
  // The long form never appears on a chip.
  expect(labels.join(" | ")).not.toMatch(/Hierophant|Sacred/);
});
