/**
 * A FORK KEEPS THE PLACE (taking a champion out of a
 * team on the Optimizer lost the picked enemy).
 *
 * Taking a member out of a NAMED team does not edit the team — a name is a
 * promise, so `setMembers` forks the plan to the scratch and moves the subject
 * there. It cloned the PLAN and nothing else, and the place is not on the plan:
 * it is the team's own (`Team.battle.place`). So the moment the subject became
 * the scratch, `shownPlace` read `customPlace` — null — and the whole Enemy
 * card emptied, because `sharedScenarioOf` hands back no shared enemy at all
 * when the plan has none and the place is null.
 *
 * `convertToScratch` already carried the place for exactly this reason ("a
 * draft forked from a team fights where the team fought, or it is not the same
 * team"); the membership fork now does the same.
 *
 * The witness is the stage chip, which is the one thing on the Enemy card that
 * names where the fight is. The fixture team fights the Demon Lord, so a fork
 * that dropped the place reads "Pick a place" instead.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";
import { enemyCard } from "./enemy-card";
import { pickTeamNamed, subjectFrame } from "./picker";

/** The fixture roster: Kael (60) and Athel (61), distinct enough to field. */
const KAEL = 60;
const ATHEL = 61;

/** `makeTeam`'s default place — the Demon Lord at his hardest — as the one
 *  namer spells it (`fightPlace.clanBoss`: "{boss} {difficulty}", both halves
 *  the game's own words). */
const PLACE = "Demon Lord Ultra Nightmare";

/** A three-member NAMED team, so taking one out still leaves a team: the
 *  narrowing-below-two path ends team mode for its own reasons (a single
 *  champion is not a team), and this spec is about the place surviving a
 *  fork, not about that. */
async function openNamedTeam(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL, ATHEL, 62], {
            name: "CB team",
            plan: {
              members: [{ heroId: KAEL }, { heroId: ATHEL }, { heroId: 62 }],
              reserveTop: 1,
              refreshSnapshot: false,
            },
          }),
        },
        { champions: [{ id: 62, typeId: 1033, name: "Elhain" }] },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
}

/** The place as the Team setup tab's Enemy card states it. */
async function shownPlace(page: Page) {
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  return enemyCard(page).getByTestId("enemy-picked");
}

test("taking a champion out of a named team keeps the fight it was aimed at", async ({ page }) => {
  await openNamedTeam(page);

  // The team fights the Demon Lord before anything is touched.
  await expect(await shownPlace(page)).toHaveText(new RegExp(PLACE));

  // Take the FIRST member out — the gesture the report names — through the
  // chip's own menu, which is the one way to remove a single member here.
  await page.getByRole("tab", { name: "Team", exact: true }).click();
  await page
    .getByRole("button", { name: /^Kael Kael$/ })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Remove from the team/ }).click();

  // The subject forked to a draft — the named team is off screen, untouched…
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toBeVisible();

  // …and the draft still fights where the team fought. Dropping the place
  // emptied the Enemy card outright, so this read "Pick a place".
  await expect(await shownPlace(page)).toHaveText(new RegExp(PLACE));
});
