/**
 * Hovering a stage champion's PORTRAIT says what she casts.
 *
 * The card states a sheet — HP, ATK, DEF, the thresholds — and a sheet is not
 * the fight. Whether a boss revives, reflects damage or strips buffs decides
 * the build far more than her DEF does, and until now the picker had nowhere
 * to say it: the champion you score against was a name over nine numbers.
 *
 * The kit comes from the CORPUS, not from a live unit, so it reads the same
 * offline and before the fight has ever been run — which is the only time the
 * picker is open. There is no fight, so a plate states the skill's OWN
 * cooldown and never a battle state: "ready" would be a claim about a battle
 * that does not exist. Passives are included — what a boss does on its own is
 * most of what the fight turns on — and carry no label of ours, since the
 * game's own name already ends in "[P]".
 *
 * The hover hangs off the portrait deliberately: the NAME beside it already
 * owns a hover (unrolling what its three-line clamp cut), and a control must
 * not have two.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";

/** The champion Kaerok Castle Normal opens with — the same one the debuff-need
 *  spec leans on, so the fixture stays one fight rather than two. */
const TYPE_ID = 21010;

const KIT = [
  { typeId: 210101, name: "Cleave", cooldown: 0, form: 1, side: "enemy", excludesSelf: false },
  { typeId: 210102, name: "Sunder", cooldown: 4, form: 1, side: "enemy", excludesSelf: false },
  // A PASSIVE — what the champion does without being told to. `hero_kit`
  // filters to actives for plan authoring (a plan cannot script a passive),
  // which left this hover claiming a boss had four skills when it has seven.
  {
    typeId: 210105,
    name: "Vengeful Shroud [P]",
    cooldown: 0,
    form: 1,
    side: "enemy",
    excludesSelf: false,
    passive: true,
  },
];

test("a stage champion's portrait says what she casts", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      hero_kit: KIT,
      // The description is what makes a plate worth opening at all — a name
      // the card could have printed itself is not new information.
      skill_texts: {
        "210102": {
          name: "Sunder",
          description: "Decreases the target's DEFENSE for 2 turns.",
          cooldown: 4,
          targets: null,
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");

  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(TYPE_ID) })
    .first();
  await expect(card).toBeVisible();

  // A TILE PER SKILL on the card, actives numbered and the passive marked —
  // the row is the glance (how many skills, how many passives) and each tile
  // carries its own plate, so nothing is ever clipped.
  await expect(card.getByText("A1", { exact: true })).toBeVisible();
  await expect(card.getByText("A2", { exact: true })).toBeVisible();
  await expect(card.getByText("P", { exact: true })).toBeVisible();

  // Hovering ONE tile says what that skill does.
  await card.getByText("A2", { exact: true }).hover();

  // Its slot and name, as the skill lists read, and the corpus text behind it.
  await expect(page.getByText("A2 · Sunder", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Decreases the target's DEFENSE for 2 turns.").first()).toBeVisible();

  // A passive needs no label of ours — the game's own name carries "[P]".
  await expect(page.getByText("passive", { exact: true })).toHaveCount(0);

  // No battle is running, so the plate must not claim a battle state: it
  // states the skill's OWN cooldown and nothing else.
  await expect(page.getByText("Ready", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Ready · cooldown 4", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Cooldown 4", { exact: true }).first()).toBeVisible();
});

test("a champion the corpus has no kit for opens no empty plate", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  // The default mock answers `hero_kit` with an empty kit, which is exactly
  // the case this covers: a boss the corpus lists no skills for must leave the
  // portrait's plain hover alone rather than opening a blank card.
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");

  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(TYPE_ID) })
    .first();
  await card.locator("img, [role='img']").first().hover();

  // NO PLATE AT ALL, which "ready is absent" does not say: `HoverCard` molds
  // whatever it is handed into a Paper, so a kit component returning null
  // still opened an empty grey rectangle over the portrait — 34×22px of
  // nothing, on the first hover of every card until its kit landed.
  //
  // Waited out rather than asserted immediately: a tooltip opens on MUI's
  // enter delay, so a count taken the instant after `hover()` reads 0 whether
  // or not a plate is coming, and the assertion proves nothing.
  await page.waitForTimeout(1200);
  await expect(page.locator('[role="tooltip"]')).toHaveCount(0);

  // Nothing claiming a cooldown state appeared over the card.
  await expect(page.getByText("Ready", { exact: true })).toHaveCount(0);
});

/**
 * A boss's ADDS are cards of their own.
 *
 * A stage's line-up is what stands on the board at turn one, so the units a
 * boss spawns are simply absent from it — the Spider's Den lists one Skavag
 * and none of the ten spiderlings she fields. You
 * build against them, so they are enemies you can pick, marked as arriving
 * rather than silently counted as present.
 */
test("a boss's spawned adds are cards of their own", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      // Kaerok Castle's opener spawns one kind of add, ten at a time.
      hero_summons: {
        [String(TYPE_ID)]: [{ typeId: 25600, slotsLimit: 10, inheritsOwnerLevel: true }],
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");

  // The add is on the board as its own card…
  const add = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(25600) })
    .first();
  await expect(add).toBeVisible();
  // …and says it ARRIVES rather than standing there from the start.
  await expect(add).toContainText("Spawned");

  // ONE card, not the ten the game fields: the card states a TYPE's sheet,
  // and ten identical cards would say nothing the first does not.
  await expect(dialog.getByRole("button").filter({ hasText: unnamedChampion(25600) })).toHaveCount(
    1,
  );
});

/**
 * A boss that swaps BODIES gets a card per body.
 *
 * The Chimera is four bosses in one row, and they are not one statline: Lion
 * carries double ATK at two thirds the DEF and triples the crit rate, so a
 * build that beats one loses to another. One card stated
 * three fights it was not.
 */
test("a boss that swaps bodies gets a card for each", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      hero_stats: {
        [String(TYPE_ID)]: {
          hp: 125000,
          atk: 50,
          def: 70,
          spd: 100,
          res: 0,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: true,
          // The three further bodies, as the corpus states them.
          forms: [
            {
              stats: {
                hp: 125000,
                atk: 60,
                def: 85,
                spd: 100,
                res: 50,
                acc: 100,
                critRate: 15,
                critDmg: 50,
              },
            },
            {
              stats: {
                hp: 125000,
                atk: 100,
                def: 50,
                spd: 100,
                res: 0,
                acc: 25,
                critRate: 45,
                critDmg: 50,
              },
            },
            {
              stats: {
                hp: 125000,
                atk: 70,
                def: 60,
                spd: 100,
                res: 25,
                acc: 50,
                critRate: 15,
                critDmg: 50,
              },
            },
          ],
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");

  // Four cards for the one champion, each naming its body.
  for (const body of ["Ultimate", "Ram", "Lion", "Viper"]) {
    await expect(dialog.getByText(body, { exact: false }).first()).toBeVisible();
  }

  // And they wear their OWN numbers: Lion's 45% crit rate is the tell that a
  // form card reads its own sheet rather than the row's 15%.
  await expect(dialog.getByText("45%", { exact: true }).first()).toBeVisible();
});
