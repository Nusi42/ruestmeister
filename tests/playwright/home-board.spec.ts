/**
 * Home before and after the game connects.
 *
 * The board (who the account is, what it holds) is kept per account, so a
 * start with the game closed shows it as last synced instead of an empty
 * page. The Game card stays up while connected, and its one action there —
 * Restart — asks first, because it closes the game.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { acceptConfirm, declineConfirm } from "./confirm";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

test("not connected, Home shows the account as last synced", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      stored_account_board: DEFAULT_RESPONSES.account_board,
    },
  });
  await page.goto("/");

  await expect(page.getByText("[TST] Test Account")).toBeVisible();
  await expect(page.getByText(/^Synced /)).toBeVisible();
  await expect(page.getByText("Resources", { exact: true })).toBeVisible();
  // The way to connect is still there beside it.
  await expect(page.getByRole("button", { name: "Start game" })).toBeVisible();
});

test("connected, Restart asks before it closes the game", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");

  await expect(page.getByText("[TST] Test Account")).toBeVisible();
  // Live: no "synced" line, the board is the game's own right now.
  await expect(page.getByText(/^Synced /)).toHaveCount(0);

  const restart = page.getByRole("button", { name: "Restart game" });
  await restart.click();
  await declineConfirm(page);
  expect((await readInvokeLog(page)).some((c) => c.command === "game_restart")).toBe(false);

  await restart.click();
  await acceptConfirm(page, "Restart");
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "game_restart"))
    .toBe(true);
});

test("brews, the XP Barrel and chickens sit in their own Leveling group", async ({ page }) => {
  const board = DEFAULT_RESPONSES.account_board;
  await mockTauri(page, {
    overrides: {
      account_board: {
        ...board,
        shards: { ...board.shards, HeroLevelUpItemMagic: 32, HeroRankUpItemGrade3: 7 },
      },
    },
  });
  await page.goto("/");

  const group = (name: string) => page.getByText(name, { exact: true }).locator("..");
  await expect(group("Leveling")).toContainText("32");
  await expect(group("Leveling")).toContainText("7");
  // The four chickens share one picture: each wears its rank as a numeral.
  await expect(group("Leveling")).toContainText("III");
  await expect(group("Shards")).toContainText("30"); // the Prism Crystals stay
  await expect(group("Shards")).not.toContainText("32");
  // The order down the card: Shards, Core, Leveling.
  const titles = await group("Leveling")
    .locator("..")
    .locator(":scope > * > :first-child")
    .allTextContents();
  expect(titles.slice(0, 3)).toEqual(["Shards", "Core", "Leveling"]);
});

test("Basalt sits under Relic materials, each rank with its numeral", async ({ page }) => {
  const board = DEFAULT_RESPONSES.account_board;
  await mockTauri(page, {
    overrides: {
      account_board: {
        ...board,
        resources: { ...board.resources, Meteor: 640 },
        shards: { ...board.shards, Carbon_Rank1: 41, Carbon_Rank4: 17 },
      },
    },
  });
  await page.goto("/");

  const group = (name: string) => page.getByText(name, { exact: true }).locator("..");
  await expect(group("Relic materials")).toContainText("640");
  await expect(group("Relic materials")).toContainText("41");
  await expect(group("Relic materials")).toContainText("IV");
  await expect(group("Relic materials")).toContainText("17");
  await expect(group("Shards")).not.toContainText("41");
  await group("Relic materials").getByText("17", { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Rank 4 Basalt");
});

test("Basalt is the row right under the Starstones", async ({ page }) => {
  const board = DEFAULT_RESPONSES.account_board;
  const materials = ["Chimera", "Alliance", "Winter", "Forest"].flatMap((family, f) =>
    ["Rare", "Epic", "Legendary", "Mythical"].map((rarity, r) => [
      `RelicCraftMaterial_${family}_${rarity}`,
      900 + f * 10 + r,
    ]),
  );
  await mockTauri(page, {
    overrides: {
      account_board: {
        ...board,
        resources: { ...board.resources, Meteor: 640, ...Object.fromEntries(materials) },
        shards: {
          ...board.shards,
          ...Object.fromEntries([1, 2, 3, 4, 5].map((rank) => [`Carbon_Rank${rank}`, 40 + rank])),
        },
      },
    },
  });
  await page.goto("/");

  const group = page.getByText("Relic materials", { exact: true }).locator("..");
  const top = async (text: string) =>
    (await group.getByText(text, { exact: true }).boundingBox())!.y;
  await expect(group.getByText("45", { exact: true })).toBeVisible();
  expect(await top("640")).toBeLessThan(await top("41"));
  expect(await top("45")).toBeLessThan(await top("Ocular Masses"));
  await expect(group.getByText("Basalt", { exact: true })).toBeVisible();
});

test("Relic materials keep their place when the account holds only Basalt", async ({ page }) => {
  const board = DEFAULT_RESPONSES.account_board;
  await mockTauri(page, {
    overrides: {
      account_board: {
        ...board,
        resources: { PlariumPoint: 12 },
        shards: { Carbon_Rank1: 41 },
      },
    },
  });
  await page.goto("/");

  const relics = page.getByText("Relic materials", { exact: true });
  await expect(relics.locator("..")).toContainText("41");
  // The group of the shop's counters comes after it, as the game surface lists them.
  await expect(relics.locator("xpath=../following-sibling::*[1]")).toContainText("12");
  // Nothing under Shards: no empty heading.
  await expect(page.getByText("Shards", { exact: true })).toHaveCount(0);
});
