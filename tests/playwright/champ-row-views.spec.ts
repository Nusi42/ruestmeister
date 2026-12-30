/**
 * The Champions row menu's read-only views: Masteries
 * opens the Optimizer's mastery tree for the row under the pointer, Skills
 * lists her kit the way the Damage row's skill picker draws it. Neither
 * writes anything.
 */
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { champCell } from "./roster";

const PROFILES = [
  {
    kitIndex: 0,
    form: 1,
    active: true,
    maxLevel: 3,
    level: 3,
    booked: 3,
    books: [],
    skillId: 100101,
    name: "Pierce",
    description: "Attacks 1 enemy.",
    formulas: ["3.0 ATK"],
    axes: [1, 7],
    partial: false,
    linear: { c0: 0, coeff: [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    reason: null,
    rotation: null,
    unresolvedFormula: [],
    unresolvedCondition: [],
  },
];

test("row menu opens the mastery tree and the skill list of that champion", async ({ page }) => {
  const base = { hp: 125, atk: 93, def: 82, spd: 107, res: 30, acc: 0, critRate: 15, critDmg: 50 };
  const aura = { stat: "Attack", absolute: false, amount: 0.33, area: "Arena" };
  await mockTauri(page, {
    overrides: {
      optimizer_skill_profile: PROFILES,
      hero_stats: {
        1001: { ...base, boss: false, aura: [{ ...aura, element: null, faction: null }] },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Masteries", exact: true }).click();
  const tree = page.getByRole("dialog");
  await expect(tree.getByText("Kael", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tree).toBeHidden();

  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Skills", exact: true }).click();
  const skills = page.getByRole("dialog");
  await expect(skills.getByText("A1 · Pierce")).toBeVisible();
  await expect(skills.getByText("Attacks 1 enemy.")).toBeVisible();
  // Her leader aura heads the list, with the area it counts in.
  await expect(skills.getByText("+33% ATK (Arena)")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_skill_profile");
  expect(calls.at(-1)?.args).toMatchObject({ championId: 60 });
});

/** A champion nobody on this account has: a picker row is her TYPE. */
const SIPHI = 7770;

test("a picker row's Skills lists the kit of that champion type", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_search: [heroRow(SIPHI, "Siphi the Lost Bride", "Undead Hordes", "magic", "legendary")],
      hero_kit: byArg("typeId", {
        [SIPHI]: [
          {
            typeId: 777001,
            name: "Dark Cut",
            cooldown: 0,
            form: 1,
            side: "enemy",
            excludesSelf: false,
            aimed: true,
          },
          {
            typeId: 777002,
            name: "Veil",
            cooldown: 4,
            form: 1,
            side: "ally",
            excludesSelf: false,
            aimed: false,
          },
          {
            typeId: 777009,
            name: "Bride's Grace",
            cooldown: 0,
            form: 1,
            side: "ally",
            excludesSelf: false,
            aimed: false,
            passive: true,
          },
        ],
      }),
      skill_texts: {
        "777002": {
          name: "Veil",
          description: "Places a Shield on all allies.",
          cooldown: 4,
          targets: null,
        },
      },
      store_get: storeWithTeams(
        { t1: teamOf([60, 61], { name: "Live", battle: { place: { t: "liveArena" } } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Champions…", exact: true }).click();
  const picker = page.getByRole("dialog");
  await picker.getByPlaceholder("Search name…").fill("Siph");
  await picker.getByText("Siphi the Lost Bride").first().click({ button: "right" });
  // A type has no masteries of its own.
  await expect(page.getByRole("menuitem", { name: "Masteries", exact: true })).toHaveCount(0);
  // Skills is the menu's only row: no divider is left over under it — the
  // one rule is the header's, under her name.
  await expect(page.getByRole("menu").getByRole("separator")).toHaveCount(1);
  await page.getByRole("menuitem", { name: "Skills", exact: true }).click();

  const skills = page.getByRole("dialog", { name: "Siphi the Lost Bride" });
  await expect(skills.getByText("A1 · Dark Cut")).toBeVisible();
  await expect(skills.getByText("A2 · Veil")).toBeVisible();
  await expect(skills.getByText("Cooldown 4 turns")).toBeVisible();
  await expect(skills.getByText("Places a Shield on all allies.")).toBeVisible();
  await expect(skills.getByText("P1 · Bride's Grace")).toBeVisible();
  // Read from the kit by type — never scored as one of our copies.
  const scored = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_skill_profile");
  expect(scored).toHaveLength(0);
});

/** A buff or debuff the skill text names wears its icon:
 *  the family's own art where its kind is shared (Rage), the
 *  game's typo of a Cyrillic C read as the Latin one. A bracket that names
 *  no effect stays plain text, and an effect with no art shows nothing —
 *  never a letter in a box beside its own name. */
test("Skills puts each named buff and debuff's icon before its name", async ({ page }) => {
  const g = (s: string) => `<color=#1eff30>[${s}]</color>`;
  await mockTauri(page, {
    overrides: {
      optimizer_skill_profile: [
        {
          ...PROFILES[0],
          description: `Attacks 1 enemy. Has a 75% chance of placing a 60% ${g("Decrease DEF")} debuff and a ${g("Poison")} debuff for 2 turns. Places a ${g("Increase C. RATE")} and an ${g("Increase С.DMG")} buff on this Champion, and fills ${g("Rage")}. Ignores ${g("Crab Shell")}. Places ${g("Smite")}. Also fills the ${g("Passive Effect")} meter.`,
        },
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Skills", exact: true }).click();
  const skills = page.getByRole("dialog");
  await expect(skills.getByText("A1 · Pierce")).toBeVisible();
  // Decrease DEF, Poison, C.RATE, C.DMG (the Cyrillic typo) and Rage (its
  // family's art, as the kind it shares has none): five pictures, each its
  // own. Nothing for Crab Shell (no art) or Passive Effect (no effect).
  // Effect art has no alt — its name stands beside it.
  const icons = skills.locator('img[alt=""]');
  await expect(icons).toHaveCount(5);
  await expect(skills.getByText("[Crab Shell]")).toBeVisible();
  // Smite is no status family: it wears the badge of Brimstone, the
  // blessing that places it.
  await expect(skills.getByRole("img", { name: "Brimstone" })).toBeVisible();
  const srcs = await icons.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
  expect(new Set(srcs).size).toBe(5);
  // The art has loaded (not a broken image holding its box).
  await expect
    .poll(() =>
      icons.evaluateAll((els) => els.every((e) => (e as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true);
  await skills.screenshot({ path: test.info().outputPath("skills-effect-icons.png") });
});
