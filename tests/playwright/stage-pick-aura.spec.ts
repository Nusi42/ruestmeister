/**
 * A stage's LEADER grants her aura to the whole enemy wave, and every surface
 * that states the fight has to include it.
 *
 * Measured live on Dragon's Lair Hard 10, round 1: the wave's HP
 * read x1.88 where the stage's own rows say +55%. The missing 33 points were
 * `Bonuses/LeaderPercent.Health` — the leader's aura, which the engine SUMS
 * with the stage's rows on the same base rather than multiplying. Without it
 * every enemy under an HP-aura leader is under-stated, and the optimizer aims
 * at a softer target than the fight.
 *
 * Three things are guarded here, because the aura can be lost three ways:
 *   1. the picker's card missing it outright;
 *   2. the Stats tab's Enemy column computing the fight a SECOND time and
 *      disagreeing with the card the pick was made on — the column and the
 *      scored `damage.enemy` numbers come from different code paths;
 *   3. the CRIT axes taking the aura as a share of the base instead of the
 *      absolute addition it is, which halves it.
 *
 * The HP numbers below are that fight's, so 1 and 2 assert against a real
 * reading rather than against our own arithmetic.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import {
  openEnemyPicker,
  pickRegion,
  rowStat,
  rowStatNumber,
  stageRow,
  unnamedChampion,
} from "./stage-picker";

/** Dragon's Lair Hard 10 round 1, slots 1 and 2. Venus leads; Liburga just
 *  receives. Bases are the corpus's own. */
const VENUS = 3500;
const LIBURGA = 6570;

type Aura = {
  stat: string;
  absolute: boolean;
  amount: number;
  area: string | null;
  element: string | null;
  faction: string | null;
};

const unscoped = (stat: string, amount: number): Aura[] => [
  { stat, absolute: false, amount, area: null, element: null, faction: null },
];

/** Venus's real aura, and the one this whole fixture was measured under. */
const HP_AURA = unscoped("Health", 0.33);

/** `hero_stats` answers per champion type — base sheet, boss flag, and aura. */
const sheets = (leaderAura: Aura[]) => ({
  [VENUS]: {
    hp: 125,
    atk: 93,
    def: 82,
    spd: 107,
    res: 30,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
    aura: leaderAura,
  },
  [LIBURGA]: {
    hp: 95,
    atk: 95,
    def: 85,
    spd: 101,
    res: 30,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
  },
});

/**
 * Open the picker on the fight this was measured on.
 *
 * Hard 10 is the picker's default (strongest tier, highest stage); round 1 is
 * where the wave lives, and it is NOT the default (the last round is).
 */
async function openWaveOne(page: Page, leaderAura: Aura[]) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: sheets(leaderAura) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  await dialog.getByRole("button", { name: "Hard", exact: true }).click();
  await dialog.getByRole("tab", { name: /^Round 1(?!\d)/ }).click();
  return { dialog, enemyCard };
}

/** One champion's row in the wave's table. */
const card = (dialog: ReturnType<Page["getByRole"]>, typeId: number) =>
  stageRow(dialog, unnamedChampion(typeId));

test("a wave's HP includes its leader's aura, not just the stage's rows", async ({ page }) => {
  const { dialog } = await openWaveOne(page, HP_AURA);

  // THE LIVE NUMBERS. Read off the real fight's units, so this asserts against
  // the game rather than against our own arithmetic. Without the aura the card
  // would print the x1.55 figures in the third column, which is the regression
  // this guards.
  for (const [typeId, liveHp, rowsOnly] of [
    [VENUS, 526889, 434411],
    [LIBURGA, 400440, 330153],
  ] as const) {
    const hp = await rowStatNumber(card(dialog, typeId), "HP");
    // Within a rounding step of what the fight showed…
    expect(Math.abs(hp - liveHp)).toBeLessThanOrEqual(2);
    // …and decisively not the stage-rows-only figure.
    expect(hp).toBeGreaterThan(rowsOnly * 1.1);
  }

  // The other five axes carry no aura here, and they already matched live —
  // pin them so a change to the fold cannot quietly move them either.
  const venus = card(dialog, VENUS);
  expect(await rowStatNumber(venus, "ATK")).toBe(13901);
  expect(await rowStatNumber(venus, "DEF")).toBe(6129);
  expect(await rowStatNumber(venus, "SPD")).toBe(107);
  expect(await rowStatNumber(venus, "RES")).toBe(133);
  expect(await rowStatNumber(venus, "ACC")).toBe(133);
});

test("the Stats tab's Enemy column states the same fight as the card picked on", async ({
  page,
}) => {
  const { dialog } = await openWaveOne(page, HP_AURA);
  await card(dialog, VENUS).click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  // The pick writes ITS reading of the enemy into the scored config
  // (`damage.enemy.hp`), while the Enemy column recomputes the fight from the
  // stored context. Computed without the aura the column read 434,411 beside a
  // target of 526,889 — the same champion, on two surfaces, 18% apart.
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  const hpRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "HP", exact: true }) });
  await expect(hpRow).toContainText("526,889");
  await expect(hpRow).not.toContainText("434,411");
});

test("a C.RATE aura adds to the crit fraction rather than scaling the base", async ({ page }) => {
  // Every axis but the crit pair takes a percent value as a share of the
  // champion's base. The crit axes do not — a "+30%" there is +0.30 to the
  // fraction, exactly as a gear crit line is (`addsDirectly`, mirrored in Rust
  // `apply_context_bonus`). Folded the other way this leader's own 15% base
  // would come out at 19.5% instead of the 45% the fight has.
  const { dialog } = await openWaveOne(page, unscoped("CriticalChance", 0.3));
  expect(await rowStat(card(dialog, VENUS), "C.RATE")).toBe("45%");
});
