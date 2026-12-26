/**
 * Settings → Enemies, the DEFAULTS column: which named enemy a new
 * scenario starts at.
 *
 * The defaults were their own card beside this table once; they
 * are its pinned first column now, so "the defaults" is a column read rather
 * than a card. The behaviour under test is unchanged.
 *
 * The pick seeds the numeric fields below it, which stay editable — so the
 * setting is "the fight I build against" while a typed number is still allowed
 * and simply means the defaults are no longer that target.
 *
 * The stored name is what the defaults RESOLVE THROUGH, not a label beside a
 * frozen copy: the numbers a config carries are a cache, and a target since
 * re-aimed (or a built-in whose shipped values changed) re-aims every card that
 * starts from it.
 */
import { expect, test } from "./fixtures";
import { defaultConfigForTest, mockTauri, readInvokeLog } from "./tauri-mock";
import { enemiesCard, enemyCell, enemyColumn } from "./enemy-card";
import { openSettingsTab } from "./nav";

const card = enemiesCard;

/** The Defaults COLUMN as {row label → value}, plus the "Starts at" row above
 *  the table — which aims that column and is not a row in it. */
async function rows(page: import("@playwright/test").Page) {
  const column = await enemyColumn(page, "Defaults");
  const startsAt = await card(page).getByRole("combobox").first().innerText();
  return { ...column, "Starts at": startsAt.trim() };
}

async function openSettings(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");
}

test("the shipped default names its target, and the fields state it", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);
  // A fresh account opens on a fight that HAS a name, not on anonymous numbers.
  expect(await rows(page)).toMatchObject({
    "Starts at": "Squishy",
    DEF: "4500",
    HP: "140000",
    ATK: "5000",
    "Ignore DEF": "25",
  });
});

test("picking a target re-aims every field at once", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);

  // `.first()`: every column now carries an Enemy type Select too, and
  // "Starts at" is the one above the table.
  await card(page).getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Tanky", exact: true }).click();

  expect(await rows(page)).toMatchObject({
    "Starts at": "Tanky",
    DEF: "7500",
    HP: "155000",
    ATK: "9000",
    "Ignore DEF": "50",
  });
});

test("None is a real choice: an unaimed card, but never a level-0 enemy", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);

  // `.first()`: every column now carries an Enemy type Select too, and
  // "Starts at" is the one above the table.
  await card(page).getByRole("combobox").first().click();
  await page.getByRole("option", { name: "None", exact: true }).click();

  // Every STATED number goes to zero…
  expect(await rows(page)).toMatchObject({
    "Starts at": "None",
    DEF: "0",
    HP: "0",
    ATK: "0",
    "Ignore DEF": "0",
  });
  // …but not the level: the formulas that read it divide by it.
  expect((await rows(page)).Level).toBe("60");
});

test("typing over a field leaves the defaults Custom, and keeps what was typed", async ({
  page,
}) => {
  await mockTauri(page);
  await openSettings(page);

  const def = await enemyCell(page, "Defaults", "DEF");
  await def.fill("6100");

  const after = await rows(page);
  // The pick SEEDS the fields; a hand-typed number is allowed and simply means
  // the defaults are no longer that target.
  expect(after["Starts at"]).toBe("Custom");
  expect(after.DEF).toBe("6100");
  // Everything the target had contributed stays — only the typed field moved.
  expect(after.ATK).toBe("5000");
});

test("a stale stored copy of a built-in cannot pin the card to old numbers", async ({ page }) => {
  // A config written while the built-ins were still editable: all three stored
  // with ATK 0 and Ignore DEF 0, and the defaults aimed at one of them. The
  // shipped numbers have moved since, and THEY are what the card must state.
  const stale = {
    ...defaultConfigForTest(),
    enemy: {
      default_enemy: "tanky",
      hp: 155000,
      def: 7500,
      atk: 0,
      level: 60,
      kind: "pvp",
      ignore_def: 0,
    },
    enemies: [
      ...[
        ["squishy", "Squishy", 140000, 4500],
        ["sturdy", "Sturdy", 175000, 6000],
        ["tanky", "Tanky", 155000, 7500],
      ].map(([id, label, hp, def]) => ({
        id,
        label,
        hidden: false,
        place: null,
        round: null,
        who: null,
        numbers: {
          hp,
          def,
          atk: 0,
          level: 60,
          kind: "pvp",
          ignore_def: 0,
          spd: 0,
          res: 0,
          acc: 0,
          max_hp_cap: null,
        },
      })),
    ],
  };
  await mockTauri(page, { overrides: { get_config: stale } });
  await openSettings(page);

  expect(await rows(page)).toMatchObject({
    "Starts at": "Tanky",
    ATK: "9000",
    "Ignore DEF": "50",
  });
});

test("renaming the target the defaults are aimed at carries the aim", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);

  // A user's target is named BY ITS LABEL, so the rename moves the name the
  // setting holds. Without that the aim falls to "Custom" mid-typing — while
  // the target is still there and still the one meant.
  const targets = card(page);
  await targets.getByRole("button", { name: "Add an enemy" }).click();
  const name = targets.getByRole("textbox").last();
  await name.fill("Mine");

  // `.first()`: every column now carries an Enemy type Select too, and
  // "Starts at" is the one above the table.
  await card(page).getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Mine", exact: true }).click();
  expect((await rows(page))["Starts at"]).toBe("Mine");

  await name.fill("Mine renamed");
  expect((await rows(page))["Starts at"]).toBe("Mine renamed");
});

test("a new target starts at the RESOLVED defaults, not a stale cache", async ({ page }) => {
  // Same stale config as above: the card resolves ATK 9000 through the name
  // while the stored cache still says 0. "Add an enemy" must seed the former.
  const stale = {
    ...defaultConfigForTest(),
    enemy: {
      default_enemy: "tanky",
      hp: 155000,
      def: 7500,
      atk: 0,
      level: 60,
      kind: "pvp",
      ignore_def: 0,
    },
  };
  await mockTauri(page, { overrides: { get_config: stale } });
  await openSettings(page);

  const targets = card(page);
  await targets.getByRole("button", { name: "Add an enemy" }).click();
  // The new column's ATK — the last spinbutton row of the ATK line.
  const atk = targets
    .locator("tr")
    .filter({ has: page.getByText("ATK", { exact: true }) })
    .getByRole("spinbutton")
    .last();
  await expect(atk).toHaveValue("9000");
});

test("a new target carries the defaults' SPD, RES and ACC, not zeros", async ({ page }) => {
  // The three axes arrived after "Add an enemy" was written, and it kept
  // seeding only HP/DEF/ATK — so a target made from Squishy-aimed defaults
  // came out at SPD/RES/ACC 0 while the fields above it read 250/600/400.
  // Worse, the Stats column names a target by MATCHING its numbers, so such a
  // target could never match the card it was made from.
  await mockTauri(page);
  await openSettings(page);

  const targets = card(page);
  await targets.getByRole("button", { name: "Add an enemy" }).click();

  // The shipped Squishy the defaults are aimed at, per axis.
  for (const [label, want] of [
    ["SPD", "250"],
    ["RES", "600"],
    ["ACC", "400"],
  ] as const) {
    const cell = targets
      .locator("tr")
      .filter({ has: page.getByText(label, { exact: true }) })
      .getByRole("spinbutton")
      .last();
    await expect(cell, `${label} of the new target`).toHaveValue(want);
  }
});

test("a boss-kind target can state its cap in HP, and it survives", async ({ page }) => {
  // A target may be boss-kind, and the Enemy-defaults card shows the flat-HP
  // box whenever it is aimed at one. `enemyDefaultsFor` used to hardcode the
  // flat cap to null, so that box discarded every number typed into it.
  await mockTauri(page);
  await openSettings(page);

  const targets = card(page);
  await targets.getByRole("button", { name: "Add an enemy" }).click();
  await targets.getByRole("textbox").last().fill("Clan Boss");

  // Boss-kind: that is what makes either cap row appear at all.
  await targets.getByRole("combobox").last().click();
  await page.getByRole("option", { name: "Boss", exact: true }).click();

  const flat = targets
    .locator("tr")
    .filter({ has: page.getByText("…or in HP", { exact: true }) })
    .getByRole("spinbutton")
    .last();
  await flat.fill("75000");
  await expect(flat).toHaveValue("75000");

  // …and the Enemy defaults aimed at it read the target's own number rather
  // than an empty box that forgets.
  // `.first()`: every column now carries an Enemy type Select too, and
  // "Starts at" is the one above the table.
  await card(page).getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Clan Boss", exact: true }).click();
  // The table states the two cap SHAPES as their own rows, so the Defaults
  // column reads the flat one under the row that names it.
  expect((await rows(page))["…or in HP"]).toBe("75000");
});

test("a starred fight is not a column of the table, and removing an enemy leaves it stored", async ({
  page,
}) => {
  // One list holds both (presets and favorites are one
  // thing) — but a starred fight is just that: it has no numbers to edit
  // here, so the table shows the numbers enemies alone, and a Remove goes by
  // id into the whole list rather than by the table's position.
  const starred = {
    id: "enemy-star",
    label: "Kaerok Castle · Stage 1",
    hidden: false,
    place: { t: "stage", region: "Region1", difficulty: "Normal", stage: 1, stageId: 1011001 },
    round: 1,
    who: { heroTypeId: 21010, slot: 0 },
    numbers: null,
  };
  const own = {
    id: "enemy-own",
    label: "Mine",
    hidden: false,
    place: null,
    round: null,
    who: null,
    numbers: {
      hp: 1,
      def: 2,
      atk: 3,
      level: 60,
      kind: "pvp",
      ignore_def: 0,
      spd: 0,
      res: 0,
      acc: 0,
      max_hp_cap: null,
    },
  };
  await mockTauri(page, {
    overrides: { get_config: { ...defaultConfigForTest(), enemies: [starred, own] } },
  });
  await openSettings(page);
  // A column's header is its name in a text field, so a column is asked for
  // by name: the user's own enemy has one, the starred fight has none.
  expect(await enemyColumn(page, "Mine")).toMatchObject({ DEF: "2" });
  expect(await enemyColumn(page, "Kaerok Castle · Stage 1")).toEqual({});

  // Remove the user's own enemy: the starred fight, unseen, survives the
  // write (settings save themselves).
  await card(page).getByRole("button", { name: "Remove", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "save_config").length)
    .toBeGreaterThan(0);
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1)!.args
    .config as { enemies: { id: string }[] };
  // The write is the whole resolved list (the built-ins ride along, as they
  // always have): the starred fight is still in it, the removed one is not.
  const ids = saved.enemies.map((e) => e.id);
  expect(ids).toContain("enemy-star");
  expect(ids).not.toContain("enemy-own");
});
