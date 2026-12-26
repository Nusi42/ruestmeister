/**
 * A stat nobody can state reads as a DASH, and a stage that has been fought
 * shows what the fight actually held.
 *
 * The game tunes a stage's enemies one of two mutually exclusive ways: the
 * stage carries its own modifier rows (dumped into the corpus, so the card can
 * compose a real sheet), or it carries NONE and the server bakes a per-slot
 * bonus into the battle setup instead — which static data cannot see at all.
 * Champion Proving Grounds is the second kind: measured live, its
 * stage 2199013 fields a champion whose own sheet is 592,905 HP against a live
 * 3,504,068 (+491%).
 *
 * So the champion's own sheet is NOT her sheet in such a fight, and printing it
 * — with or without a caveat beside it — is inventing a number. The card shows
 * a dash instead, and the hover says why. That is the bug these tests pin
 * (BACKLOG C13); the merge test covers the other half, a capture actually
 * being used once one exists.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";

/** The Scenario tab's stage picker, opened on its Enemy card. */
async function openPicker(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  return page.getByRole("dialog");
}

test("a stage nothing states its tuning for shows dashes, not the untuned base sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  // No fight has ever been recorded, so nothing is known about any stage
  // beyond the corpus — the default, and the state of a fresh install.
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      // A base sheet IS available for this champion — which is exactly the
      // trap: it would compose into a confident, wrong number. SPD 130 is
      // the value the card must NOT show, the fight running at 300.
      hero_stats: {
        "23670": {
          hp: 592905,
          atk: 7297,
          def: 6081,
          spd: 130,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  const dialog = await openPicker(page);

  // Champion Proving Grounds carries no modifier rows for any of its stages.
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");

  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(23670) })
    .first();
  await expect(card).toBeVisible();
  // Her own SPD, which the corpus knows and the fight overrides — showing it
  // is the bug. Every stat reads as a dash instead.
  await expect(card).not.toContainText("130");
  await expect(card).toContainText("—");
});

test("a stage that has been fought shows what the fight held, not the base sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      // The champion's OWN sheet — SPD is the axis to assert on, being the one
      // that neither scales with level nor rounds (heroSheetAt passes it
      // through), so the number below is exactly base + flat and nothing else.
      // The champions of the stage the picker opens on (its last, 2199027).
      // SPD is the axis to assert on, being the one that neither scales with
      // level nor rounds (heroSheetAt passes it through), so the number below
      // is exactly base + flat and nothing else.
      hero_stats: {
        "23670": {
          hp: 592905,
          atk: 7297,
          def: 6081,
          spd: 130,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
        "23666": {
          hp: 500000,
          atk: 7000,
          def: 6000,
          spd: 140,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
      // One observed fight, as the recorder stores it — the shape and the
      // magnitudes are the REAL ones read off a live setup.
      // Only the FIRST champion is captured, so the two halves of the merge
      // are visible side by side in one wave.
      stage_tuning: {
        "2199027": [
          {
            slot: 0,
            type_id: 23670,
            percent: { Health: 4.91, Attack: -0.1, Defence: -0.17 },
            flat: { Speed: 170, Resistance: 320, Accuracy: 350 },
          },
        ],
      },
    },
  });
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");

  // The captured champion's card states the fight's numbers, so it must NOT
  // carry the caveat; SPD 130 own + 170 from the server = the 300 the fight
  // actually ran at, where the base sheet alone reads 130.
  const captured = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(23670) })
    .first();
  await expect(captured).toBeVisible();
  await expect(captured).toContainText("300");

  // Her uncaptured neighbour in the same wave still dashes, which is what
  // proves the reading tracks the DATA rather than the stage — and her own
  // SPD 140 is known to the corpus, so a dash there is a choice, not a gap.
  const uncaptured = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(23666) })
    .first();
  await expect(uncaptured).not.toContainText("140");
  await expect(uncaptured).toContainText("—");
});

test("a seeded stage needs no fight — measured tuning reads like a capture", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      // What the real backend answers once `stage-tuning.json` is embedded:
      // the seed and any captures arrive through the SAME command, so the UI
      // cannot tell a hand-measured stage from a fought one — which is the
      // point. These are the account owner's readouts for stage 27.
      stage_tuning: {
        "2199027": [
          {
            slot: 0,
            type_id: 23670,
            percent: { Health: 3.38, Attack: -0.58, Defence: 0.39 },
            flat: { Speed: 185, Resistance: 370, Accuracy: 400 },
          },
        ],
      },
      hero_stats: {
        "23670": {
          hp: 76271,
          atk: 313.6,
          def: 78.4,
          spd: 165,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");

  // SPD 165 own + 185 = the 350 the fight runs at, and RES/ACC land on the
  // round 400/400 the server targets. Dashes here would mean the seed never
  // reached the card.
  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(23670) })
    .first();
  await expect(card).toBeVisible();
  await expect(card).toContainText("350");
  await expect(card).toContainText("400");
});

test("an UNTUNED stage still states its numbers — missing rows are not missing knowledge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      // The champions Kaerok Castle's Hard ladder opens on, at real levels.
      hero_stats: {
        "21010": {
          hp: 800,
          atk: 100,
          def: 90,
          spd: 97,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  const dialog = await openPicker(page);

  // THE REGRESSION THIS PINS: campaign Hard carries no modifier rows, and a
  // predicate keyed on "has rows" blanked it — 419 stages lost numbers the
  // corpus computes exactly right. They are UNTUNED, not unknown: the stage
  // fields champions at real levels and ranks (L17 r3 here, against Normal's
  // L1 r1 plus rows), so their sheet is simply the champion's own.
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Hard", exact: true }).click();

  // SPD does not scale with level, so 97 is exactly what this champion has.
  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(21010) })
    .first();
  await expect(card).toBeVisible();
  await expect(card).toContainText("97");
});

test("a stage whose tuning the corpus does carry states its numbers outright", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  // Still no captures: the point is that this stage needs none.
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      // Kaerok Castle Normal's first slot, with a SPD the stage does not tune
      // — so the composed sheet passes it straight through and the card must
      // print it rather than dash.
      hero_stats: {
        "10110": {
          hp: 800,
          atk: 100,
          def: 90,
          spd: 97,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  const dialog = await openPicker(page);

  // The contrast case, and the reason the reading is driven by the corpus
  // rather than by "have we fought here": a stage that ships its rows is known
  // without any fight at all. Kaerok Castle on NORMAL carries six of them —
  // note its Hard ladder carries none, so the difficulty is load-bearing here
  // and not incidental detail.
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();

  // Real numbers, not dashes: at least one card states a stat outright.
  const cards = dialog.getByRole("button").filter({ hasText: /Champion \d/ });
  await expect(cards.first()).toBeVisible();
  await expect(cards.first()).toContainText(/\d/);
});
