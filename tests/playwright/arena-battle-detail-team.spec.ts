/**
 * A RECORDED BATTLE'S TEAMS ARE THE TEAMS THAT FOUGHT: a champion who never
 * moved and was never hit still fought, so Arena stats' Battle card shows
 * all four of ours, in its header and in the Your team table — a fight kept
 * before every champion had a line gets hers on reading.
 *
 * AN ENEMY'S CLAN ON A BATTLE PLAYED BY HAND: the game's own arena log names
 * no clan, so the battle takes the one known for that enemy (by user id) —
 * here from an earlier battle a routine played against them. The tag stands
 * behind the name in the Battle card and on the list's row; a Live Arena
 * opponent's full clan name follows it where there is room, cut first.
 */
import { expect, test } from "./fixtures";
import { byArg, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";

const OURS = [7500, 3560, 9000, 4100];
const THEIRS = [7501, 3561, 9001, 4101];
const unit = (typeId: number, ally: boolean, dealt: number) => ({
  typeId,
  ally,
  dealt,
  taken: 1000,
  healed: 0,
  tried: 0,
  landed: 0,
  resisted: 0,
  turns: 3,
  kills: 0,
  died: false,
  buffs: 0,
  skills: [],
});
const build = (typeId: number, ally: boolean) => ({ typeId, ally, heroId: 0, stats: {} });

/** Played by hand against enemy 101: the fourth of ours never moved. */
const hand = {
  id: "hand",
  kind: "classic",
  atMs: Date.now() - 60_000,
  enemyId: 101,
  enemyName: "Hand Enemy",
  enemyTeams: [THEIRS],
  enemyPower: 120_000,
  enemyAccountPower: 0,
  teams: [{ id: 201, name: "Slow", champs: OURS }],
  myPower: null,
  won: true,
  points: 20,
  rounds: [],
  chance: null,
  how: "hand",
  fights: [
    {
      key: "f1",
      turns: 12,
      quick: false,
      units: [
        unit(OURS[0], true, 50_000),
        unit(OURS[1], true, 40_000),
        unit(OURS[2], true, 30_000),
        ...THEIRS.map((x) => unit(x, false, 20_000)),
      ],
      builds: [...OURS.map((x) => build(x, true)), ...THEIRS.map((x) => build(x, false))],
    },
  ],
};
/** A routine's battle against the same enemy, days before: it kept the tag. */
const earlier = {
  ...hand,
  id: "earlier",
  atMs: Date.now() - 3 * 86_400_000,
  enemyName: "Hand Enemy",
  enemyClan: "QRX",
  how: "auto",
  chance: 0.6,
  fights: [],
};

test("a hand battle shows all four of ours and the enemy's clan", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [earlier, hand], avoided: [], gems: [] },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Arena stats");
  await page.getByRole("tab", { name: "Battles" }).click();
  const row = page.locator("[data-battle-row]").filter({ hasText: "Hand Enemy" }).first();
  await expect(row.getByText("[QRX]", { exact: true })).toBeVisible();

  const card = page.getByTestId("arena-battle-detail");
  await expect(card.getByText("Hand Enemy", { exact: true })).toBeVisible();
  await expect(card.getByTestId("clan-tag")).toHaveText("[QRX]");
  // The header's faces: four of ours, four of theirs.
  // The swords between them (named "Against"); each side edged, its strip inside.
  const vs = card
    .locator("[data-against]")
    .filter({ has: page.getByRole("img", { name: "Against", exact: true }) });
  await expect(vs.locator("xpath=preceding-sibling::*[1]/*/*")).toHaveCount(4);
  await expect(vs.locator("xpath=following-sibling::*[1]/*/*")).toHaveCount(4);
  // The Your team table: a row per champion, the idle one's damage 0.
  const ourTable = card.getByTestId("end-table-ours");
  await expect(ourTable.locator("[data-end-row]")).toHaveCount(4);
  await page.screenshot({ path: shotPath("arena-detail-after.png") });
});

const LONG_CLAN = "The Very Long Clan Name Of Ours";
const live = {
  id: "live",
  kind: "live",
  atMs: Date.now() - 60_000,
  enemyId: 500,
  enemyName: "Live Rival",
  enemyTeams: [[3560, 9000]],
  enemyPower: 0,
  enemyAccountPower: 0,
  teams: [{ id: 0, name: "Draft team", champs: [3560] }],
  won: true,
  points: 9,
  rounds: [],
  how: "auto",
  fights: [],
  draft: {
    teamId: "t-live",
    weFirst: true,
    steps: [],
    us: { points: 7500 },
    them: { userId: 500, points: 8000, clan: { name: LONG_CLAN, tag: "LCN" } },
    draftMs: 60_000,
    battleMs: 200_000,
  },
};

test("a Live Arena rival's clan: the tag always, the full name where there is room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [live], avoided: [], gems: [] },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Arena stats");
  await page.getByRole("tab", { name: "Live Arena" }).click();
  await page.getByRole("tab", { name: "Battles" }).click();
  const isCut = (el: Element) => el.scrollWidth > el.clientWidth + 1;
  // The Battle card's header has the room: tag and full name, whole.
  const card = page.getByTestId("arena-battle-detail");
  await expect(card.getByTestId("clan-tag")).toHaveText("[LCN]");
  await expect(card.getByTestId("clan-name")).toHaveText(LONG_CLAN);
  expect(await card.getByTestId("clan-name").evaluate(isCut)).toBe(false);
  // The list's row is tight: the full name gives way, the tag stays whole.
  await page.screenshot({ path: shotPath("arena-detail-clan-live.png") });
  const row = page.locator("[data-battle-row]").filter({ hasText: "Live Rival" });
  await expect(row.getByTestId("clan-tag")).toHaveText("[LCN]");
  expect(await row.getByTestId("clan-name").evaluate(isCut)).toBe(true);
  expect(await row.getByTestId("clan-tag").evaluate(isCut)).toBe(false);
});

function shotPath(file: string) {
  const dir = process.env.ARENA_DETAIL_SHOTS;
  return dir ? `${dir}/${file}` : test.info().outputPath(file);
}
