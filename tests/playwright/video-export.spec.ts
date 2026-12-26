/**
 * The video export dialog. Its failure mode is silence: the phases before
 * encoding (reading turns, loading art from the game) show 0% while they work,
 * so a slow one is indistinguishable from a hang — and an icon fetch that never
 * answers used to hang the whole export behind a semaphore that never freed.
 */
import { expect, test } from "./fixtures";
import { mockTauri, openingRow, slow } from "./tauri-mock";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";

const FIGHT = { index: 0, started_ms: 1, turns: 1, opponent: "Chimera" };

function unit(id: number, typeId: number, name: string, ownerId: number) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp: 10_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 200 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const SNAP = {
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  // Type ids NOTHING SHIPS. Champion portraits are bundled with the app and
  // `GameIcon` draws those without asking the bridge at all, so a real id here
  // (Senna 8730, the Chimera 5000) would finish the art phase before the
  // first assertion could see it — and the "art that never loads" premise
  // below would silently stop being tested.
  teams: [
    { index: 0, is_player: true, units: [unit(1, 9_999_990, "Senna Amberheart", 0)] },
    { index: 1, is_player: false, units: [unit(9, 9_999_980, "Chimera", 1)] },
  ],
};

/**
 * This proof also guards the STAGE'S CSS, which is why it is worth its long
 * budget. `collectCss` copies every rule in the document into the SVG the
 * stage rasterizes through, and a rule the SVG cannot parse takes the whole
 * sheet with it — the stage then renders nothing, silently, and the export
 * sits in its art phase until the icon budget expires. That is precisely the
 * failure below.
 *
 * It happened for real: an `@property` registration added to the
 * theme for the run queue's travelling edge was copied in here and hung every
 * export. `collectCss` now drops those. Anything else added to the document's
 * stylesheets that the SVG cannot take will surface as THIS test timing out
 * rather than as anything nearer the cause, so read it that way.
 */
test("the export says which phase it is in, and art that never loads cannot hang it", async ({
  page,
}) => {
  // The export waits out its own 20 s icon-warm budget before it gives up on
  // art and proceeds — so this one proof cannot fit the default 15 s budget.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.testLong);
  await mockTauri(page, {
    overrides: {
      recorder_fights: [FIGHT],
      recorder_timeline: [{ index: 0, turn: 1, tick: 0, round: 1, unix_ms: 1 }],
      recorder_board: SNAP,
      recorder_history: [openingRow()],
      battle_state: SNAP,
      // The game answers for art far later than any frame can wait — the case
      // that used to hang the export behind six permanently-held semaphore
      // slots. Later than the export's 20 s warm budget is all "never" has to
      // mean here, and a 25 s stall keeps the proof inside one test budget;
      // the bare SLOW sentinel (30 s) could only be observed by a test allowed
      // to run longer than the suite's ceiling.
      icon: slow(null, 25_000),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Make a video…" }).click();
  await page.getByRole("button", { name: "Make the video" }).click();

  // It reports what it is doing rather than sitting mute at 0%.
  await expect(page.getByText(/Reading the recorded turns|Loading champion art/)).toBeVisible();

  // And it gets PAST the art phase despite the icons never arriving. It has to
  // sit out the full 20 s warm budget first, so this one assertion outlasts the
  // default expect budget — it may not exceed the test budget set above.
  await expect(page.getByText(/Drawing the frames|Saving/)).toBeVisible({ timeout: 25_000 });
});
