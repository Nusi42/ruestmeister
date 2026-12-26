/**
 * The Index page: every champion of the game in the
 * Champions page's table, each at level 60 with 6 stars, fully ascended and
 * without gear — only the champions an account can own. The Roster filter splits the ones the account has from the
 * ones it misses, and a double click reads a champion's skills.
 */
import { expect, test } from "./fixtures";
import { byArg, distinctHeroes, heroRow, mockTauri } from "./tauri-mock";

const KAEL = 1001;
/** Nobody on this account has her; 7776 is her most ascended form. */
const SIPHI = 7770;
const SIPHI_TOP = 7776;
const BOSS = 21080;

const sheet = (spd: number) => ({
  hp: 1000,
  atk: 100,
  def: 100,
  spd,
  res: 30,
  acc: 0,
  critRate: 15,
  critDmg: 50,
  boss: false,
});

test("the Index lists the game's champions, splits the roster and reads skills", async ({
  page,
}) => {
  const heroes = distinctHeroes();
  await mockTauri(page, {
    overrides: {
      ...heroes,
      hero_search: [
        ...(heroes.hero_search as unknown[]),
        {
          ...heroRow(SIPHI, "Siphi the Lost Bride", "Undead Hordes", "magic", "legendary"),
          topTypeId: SIPHI_TOP,
        },
        // A stage boss: no account can own her, so the Index leaves her out.
        { ...heroRow(BOSS, "Fire Knight", "Unknown", "force", "legendary"), collectible: false },
      ],
      hero_stats: { [KAEL]: sheet(101), [SIPHI_TOP]: sheet(113) },
      hero_kit: byArg("typeId", {
        [SIPHI_TOP]: [
          {
            typeId: 777001,
            name: "Dark Cut",
            cooldown: 0,
            form: 1,
            side: "enemy",
            excludesSelf: false,
            aimed: true,
          },
        ],
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Index", exact: true }).click();
  await expect(page.getByText("3 champions")).toBeVisible();
  await expect(page.getByText("Fire Knight")).toHaveCount(0);

  // The Roster filter: only the champions this account does not have.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.locator('button[value="missing"]').first().click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();
  await page.keyboard.press("Escape");

  // A level-60 sheet in her most ascended form: the table has her speed,
  // and none of the columns only a copy fills.
  await page.getByRole("button", { name: "Table with stats" }).click();
  await expect(page.getByRole("row", { name: /Siphi the Lost Bride/ })).toContainText("113");
  await expect(page.getByRole("columnheader", { name: "Gear" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Lv" })).toHaveCount(0);

  // A double click reads her skills.
  await page.getByRole("row", { name: /Siphi the Lost Bride/ }).dblclick();
  const skills = page.getByRole("dialog", { name: "Siphi the Lost Bride" });
  await expect(skills.getByText("A1 · Dark Cut")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(skills).toBeHidden();

  // The card view draws no empty gear map: she can wear none here.
  await page.getByRole("button", { name: "Full cards", exact: true }).click();
  await expect(page.getByText("Siphi the Lost Bride").first()).toBeVisible();
  await expect(page.locator("[data-gear-map]")).toHaveCount(0);
});
