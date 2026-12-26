/**
 * PRE-PLAY ON EVERY PLAY BUTTON: Off · On · Find
 * better skill casts beside the battle mode, never hidden, dimmed with its
 * reason. The search's numbers live only on the team's battle plan, on its
 * own tab; pre-play with the game's Auto starts the battle with the Auto
 * box off.
 */
import { expect, test, type Page } from "./fixtures";
import { byArg, heroRow, mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";
import { openPage } from "./nav";

const SENNA = 8730;
const SENNA_ID = 70;
const DUNGEON = {
  t: "dungeon",
  region: "DragonsLair",
  difficulty: "Hard",
  stage: 20,
  stageId: 2069020,
};

function store(battle: Record<string, unknown> = {}) {
  return {
    store_get: storeWithTeams(
      { t1: teamOf([SENNA_ID], { name: "Crew", battle }) },
      { champions: [{ id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" }] },
    ),
    hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
  };
}

async function openPlanTab(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
}

function prePlayOption(page: Page, name: string) {
  return page
    .getByRole("group", { name: "Pre-play", exact: true })
    .getByRole("button", { name, exact: true });
}

test("the battle plan's own tab holds the search, and the Play menu reads it", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: store({ place: DUNGEON, plan: [{ kind: "auto", id: "p1" }] }),
  });
  await openPlanTab(page);

  // No turns back yet: the search is dimmed in the Play menu.
  await page.getByRole("button", { name: "Other ways to play" }).click();
  await expect(prePlayOption(page, "Find better skill casts")).toBeDisabled();
  await page.keyboard.press("Escape");

  // The third tab beside Skill priorities and Battle goal.
  await page.getByRole("tab", { name: "Better skill casts" }).click();
  const card = page.locator('[data-shot="plan-search"]');
  await expect(card).toBeVisible();
  await card.getByRole("switch", { name: "Look for better skill casts" }).check();
  const turns = card.getByRole("spinbutton").first();
  await expect(turns).toHaveValue("12");
  await turns.fill("8");
  await turns.press("Tab");
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1);
      const teams = (w?.args?.doc ?? w?.args?.value ?? w?.args) as unknown;
      return JSON.stringify(teams ?? null).includes('"search":{"turns":8');
    })
    .toBe(true);
  // The tab says how far it looks.
  await expect(page.getByRole("tab", { name: /Better skill casts/ })).toContainText("8");

  // Now the Play menu offers it, and the run plays by the plan.
  await page.getByRole("button", { name: "Other ways to play" }).click();
  await expect(prePlayOption(page, "Find better skill casts")).toBeEnabled();
  await prePlayOption(page, "Find better skill casts").click();
  await expect(prePlayOption(page, "Find better skill casts")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Best move never searches: the option is dimmed, the pick plays On.
  await page.getByRole("menuitem").filter({ hasText: "Best move" }).first().click();
  await expect(prePlayOption(page, "Find better skill casts")).toBeDisabled();
  await expect(prePlayOption(page, "On")).toHaveAttribute("aria-pressed", "true");
});

test("pre-play with the game's Auto starts the battle with the Auto box off", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: store({ place: DUNGEON }) });
  await openPlanTab(page);

  await expect(page.getByRole("button", { name: "Auto battle", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Other ways to play" }).click();
  // No plan: the search has nothing to read; On is live with Auto.
  await expect(prePlayOption(page, "Find better skill casts")).toBeDisabled();
  await prePlayOption(page, "On").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("play-press").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  // The app turns Auto on after the verdict, never before.
  expect(call?.args?.switches).toMatchObject({ quick: false, auto: false });
});

test("a routine step with pre-play On shows its lit chip", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store({ place: DUNGEON, plan: [{ kind: "auto", id: "p1" }] }),
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Runs",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 1,
                  stopAfterMisses: 0,
                  how: { way: "plan", superRaid: false, prePlay: "on" },
                  skipped: false,
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  // Battle plan with pre-play On, no search for better casts.
  await expect(page.getByText("Pre-play", { exact: true }).locator("visible=true")).toHaveCount(1);
  await expect(page.getByText("Pre-play + better casts")).toHaveCount(0);
});

const KIT = [
  { typeId: 87301, name: "Skill 1", cooldown: 0, form: 1, side: "enemy" },
  { typeId: 87302, name: "Skill 2", cooldown: 3, form: 1, side: "ally" },
];

/** The last teams document the app wrote, as text. */
async function lastTeamsSaved(page: Page): Promise<string> {
  const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1);
  return JSON.stringify(w?.args ?? null);
}

test("the Better skill casts card: a switch, how far back, and each champion's skills", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const battle = { place: DUNGEON, plan: [{ kind: "auto", id: "p1" }] };
  await mockTauri(page, {
    overrides: { ...store(battle), hero_kit: byArg("typeId", { [SENNA]: KIT }) },
  });
  await openPlanTab(page);
  await page.getByRole("tab", { name: "Better skill casts" }).click();
  const card = page.locator('[data-shot="plan-search"]');
  const on = card.getByRole("switch", { name: "Look for better skill casts" });

  // Off: the switch alone.
  await expect(on).not.toBeChecked();
  await expect(card.getByRole("spinbutton")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "More settings" })).toHaveCount(0);

  // On: 12 turns back, the shipped number.
  await on.check();
  const howFar = card.getByRole("spinbutton").first();
  await expect(howFar).toHaveValue("12");
  await howFar.fill("7");
  await howFar.press("Tab");
  await expect.poll(() => lastTeamsSaved(page)).toContain('"turns":7');

  // Off stores 0 turns; on again brings the 7 back.
  await on.uncheck();
  await expect.poll(() => lastTeamsSaved(page)).toContain('"turns":0');
  await expect(card.getByRole("spinbutton")).toHaveCount(0);
  await on.check();
  await expect(card.getByRole("spinbutton").first()).toHaveValue("7");

  // Advanced: from, not before, and the champion's skills, each a press.
  await expect(card.getByRole("spinbutton")).toHaveCount(3);
  const skills = card.getByRole("group", { name: "Senna Amberheart" });
  await expect(card.locator("[data-face]")).toHaveCount(1);
  const second = skills.getByRole("button", { name: /^A2/ });
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => lastTeamsSaved(page)).toContain('"skipSkills":{"0":[87302]}');
});

test("a skill switched off stays off after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const battle = {
    place: DUNGEON,
    plan: [{ kind: "auto", id: "p1" }],
    search: { turns: 9, from: 1, notBefore: 0, skipSkills: { "0": [87302] } },
  };
  await mockTauri(page, {
    overrides: { ...store(battle), hero_kit: byArg("typeId", { [SENNA]: KIT }) },
  });
  await openPlanTab(page);
  await page.getByRole("tab", { name: "Better skill casts" }).click();
  const card = page.locator('[data-shot="plan-search"]');
  await expect(card.getByRole("switch", { name: "Look for better skill casts" })).toBeChecked();
  await expect(card.getByRole("spinbutton").first()).toHaveValue("9");
  const skills = card.getByRole("group", { name: "Senna Amberheart" });
  await expect(skills.getByRole("button", { name: /^A1/ })).toHaveAttribute("aria-pressed", "true");
  await expect(skills.getByRole("button", { name: /^A2/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("stop once the goal is met is saved with the search and read back", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const battle = {
    place: DUNGEON,
    plan: [{ kind: "auto", id: "p1" }],
    search: { turns: 9, from: 1, notBefore: 0 },
  };
  await mockTauri(page, {
    overrides: { ...store(battle), hero_kit: byArg("typeId", { [SENNA]: KIT }) },
  });
  await openPlanTab(page);
  await page.getByRole("tab", { name: "Better skill casts" }).click();
  const card = page.locator('[data-shot="plan-search"]');
  const stop = card.getByRole("switch", { name: "Stop once the goal is met" });
  // Off by default: every skill cast of a turn is tried for the most damage.
  await expect(stop).not.toBeChecked();
  await stop.check();
  await expect.poll(() => lastTeamsSaved(page)).toContain('"firstMet":true');
  await stop.uncheck();
  await expect.poll(() => lastTeamsSaved(page)).not.toContain('"firstMet"');
});

test("a skill's hover says what it does, in the game's words", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const battle = {
    place: DUNGEON,
    plan: [{ kind: "auto", id: "p1" }],
    search: { turns: 9, from: 1, notBefore: 0 },
  };
  await mockTauri(page, {
    overrides: {
      ...store(battle),
      hero_kit: byArg("typeId", { [SENNA]: KIT }),
      skill_texts: {
        87301: {
          name: "Skill 1",
          description: "Attacks 1 enemy. Places a Weaken debuff.",
          cooldown: 0,
          targets: null,
        },
      },
    },
  });
  await openPlanTab(page);
  await page.getByRole("tab", { name: "Better skill casts" }).click();
  const card = page.locator('[data-shot="plan-search"]');
  await card
    .getByRole("group", { name: "Senna Amberheart" })
    .getByRole("button", { name: /^A1/ })
    .hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "The app may try" });
  await expect(tip).toContainText("Attacks 1 enemy. Places a Weaken debuff.");
});
