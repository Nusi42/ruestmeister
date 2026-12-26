/**
 * NO BATTLE STARTS THAT THE ENERGY CANNOT PAY FOR.
 *
 * A run with no count played one battle too many: the price was checked
 * before the first try only, while every next battle is started by the
 * re-entry itself (`restart_place`), so the last one went to the game short
 * of energy and the game opened its energy refill window. Here the account
 * holds one battle's energy; the first battle spends it, and the run must end
 * on its `outOf` limit without asking for another start.
 */
import { expect, test } from "./fixtures";
import { pickBattleTeam } from "./picker";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  afterCommand,
  heroRow,
  hudAfter,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const SENNA = 8730;
const BALAR = 8640;
const SENNA_ID = 70;
const BALAR_ID = 71;
/** A made-up dungeon stage at 20 energy a battle. */
const PLACE = { t: "dungeon", region: "spider", stage: 10, stageId: 2209010 };
const COST = {
  charged: "start",
  first: [{ resource: "Energy", amount: 20 }],
  later: [{ resource: "Energy", amount: 20 }],
  unread: false,
  spent: [],
};

test("a run until the energy runs out starts no battle it cannot pay for", async ({ page }) => {
  // A whole battle plays out on the mock's clock first.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        { t1: teamOf([SENNA_ID, BALAR_ID], { name: "Spider team", battle: { place: PLACE } }) },
        {
          champions: [
            { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
            { id: BALAR_ID, typeId: BALAR, name: "Balar the Lost" },
          ],
        },
      ),
      hero_search: [
        heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary"),
        heroRow(BALAR, "Balar the Lost", "Knight Revenant", "void", "legendary"),
      ],
      picker_squad: [SENNA_ID, BALAR_ID],
      place_cost: COST,
      // One battle's energy; the start spends it, and some came back since.
      resource_snapshot: afterCommand("test_battle", { Energy: 20 }, { Energy: 12 }),
      battle_hud_input: hudAfter("test_battle"),
      recorder_fights: [{ index: 0, started_ms: Date.now(), turns: 2, opponent: "", won: true }],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /Spider team/);

  // 0 battles: until it is stopped, or a battle can no longer be paid for.
  await page.getByRole("spinbutton").nth(0).fill("0");
  await page.getByRole("button", { name: "Auto battle", exact: true }).click();

  // The end mark names what ran out: 12 of the 20 a battle takes.
  await expect(page.getByRole("img", { name: /^12 of 20 Energy/ })).toBeVisible({
    timeout: 20_000,
  });
  const log = await readInvokeLog(page);
  // One start, and no re-entry that would have started the battle too many.
  expect(log.filter((c) => c.command === "test_battle")).toHaveLength(1);
  expect(log.some((c) => c.command === "restart_place")).toBe(false);
});
