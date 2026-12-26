/**
 * DRAG TIMINGS on a big account (opt-in: `PERF=1 npx playwright test
 * perf-drag.spec.ts --reporter=list`). Not a gate — it prints, per board,
 * how long a drag takes to start and what each pointer move costs, with a
 * 300-champion team, its queue entry folded and open, and a 100-IF plan.
 * The numbers to compare are before/after a change on the same machine
 * (seconds per move on a real account). How to read
 * them: docs/testing.md, "Drag timings".
 */
import { expect, test, type Page } from "./fixtures";
import { pickTeamNamed } from "./picker";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import { distinctHeroes, heroRow, mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

test.skip(!process.env.PERF, "timings only: PERF=1");

const N = 300;
const champs = Array.from({ length: N }, (_, i) => ({
  id: 1000 + i,
  typeId: 9000 + i,
  name: `Champ ${i + 1}`,
}));

async function setup(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_search: [
        heroRow(1001, "Kael", "Dark Elves", "magic", "rare"),
        ...champs.map((c) => heroRow(c.typeId, c.name, "Dark Elves", "magic", "rare")),
      ],
      store_get: storeWithTeams(
        { t1: teamOf([60, ...champs.map((c) => c.id)], { name: "Big" }) },
        { champions: champs },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
}

async function timeDrag(page: Page, from: ReturnType<Page["locator"]>, label: string) {
  await from.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  const t0 = Date.now();
  await page.mouse.move(a.x + a.width / 2 + 15, a.y + a.height / 2, { steps: 2 });
  await expect(page.getByTestId("drop-bin")).toBeVisible({ timeout: PLAYWRIGHT_TIMEOUTS.perfDrag });
  const t1 = Date.now();
  const lat: number[] = [];
  for (let i = 0; i < 5; i++) {
    const s = Date.now();
    await page.mouse.move(a.x + 40 + i * 20, a.y + 60 + i * 10);
    await page.evaluate(
      () =>
        new Promise((r) => {
          requestAnimationFrame(() => r(null));
        }),
    );
    lat.push(Date.now() - s);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
  console.log(`PERF ${label}: start ${t1 - t0} ms, moves ${lat.join(",")} ms`);
}

test("perf team tab", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.perfDrag);
  await setup(page);
  await expect(page.getByRole("button", { name: "Kael", exact: true }).first()).toBeVisible({
    timeout: 60000,
  });
  await timeDrag(page, page.getByRole("button", { name: "Kael", exact: true }).first(), "team tab");
});

test("perf optimizer strip", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.perfDrag);
  await setup(page);
  await page.getByRole("navigation").getByRole("button", { name: "Optimizer" }).click();
  const t0 = Date.now();
  await pickTeamNamed(page, "Big");
  console.log(`PERF pick team: ${Date.now() - t0} ms`);
  const chip = page.getByRole("button", { name: /Champ 1 / }).first();
  await expect(chip).toBeVisible({ timeout: PLAYWRIGHT_TIMEOUTS.perfDrag });
  await timeDrag(page, chip, "optimizer strip");
});

test("perf queue entry", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.perfDrag);
  const base = storeWithTeams(
    {
      p1: teamOf([60, ...champs.map((c) => c.id)], {
        name: "Big",
        plan: { members: [{ heroId: 60 }, ...champs.map((c) => ({ heroId: c.id }))] },
      }),
    },
    { champions: champs },
  ) as Record<string, unknown>;
  base.ui = { lastChampionId: 60, lastTeamId: "p1" };
  base.optimizerQueue = {
    entries: [
      { id: "t", kind: "team", state: "waiting", teamId: "p1", reserves: true, members: {} },
      { id: "a", kind: "single", state: "waiting", heroId: 61, reserves: false, reserveTop: 0 },
    ],
    reserved: {},
  };
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: base } });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Optimizer" }).click();
  const grip = page.getByLabel("Reorder").first();
  await expect(grip).toBeVisible({ timeout: PLAYWRIGHT_TIMEOUTS.perfDrag });
  await timeDrag(page, grip, "queue entry (folded)");
  await page
    .getByRole("button", { name: /members/i })
    .first()
    .click();
  await timeDrag(page, page.getByLabel("Reorder").first(), "queue entry (members open)");
});

test("perf plan board", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.perfDrag);
  const hp = (id: string) => ({
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n: 50 },
  });
  const plan = Array.from({ length: 100 }, (_, i) => ({
    kind: "if",
    id: `i${i}`,
    cond: { t: "group", id: `g${i}`, op: "and", terms: [hp(`h${i}a`), hp(`h${i}b`)] },
    then: [{ kind: "auto", id: `a${i}` }],
    else: [],
  }));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams({ t1: teamOf([60, 61], { name: "Plan", battle: { plan } }) }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const grip = page.getByLabel("Drag IF skill priority").first();
  await expect(grip).toBeVisible({ timeout: PLAYWRIGHT_TIMEOUTS.perfDrag });
  const a = (await grip.boundingBox())!;
  await page.mouse.move(a.x + 4, a.y + 4);
  await page.mouse.down();
  const t0 = Date.now();
  await page.mouse.move(a.x + 20, a.y + 4, { steps: 2 });
  await expect(page.getByTestId("drop-bin")).toBeVisible({ timeout: PLAYWRIGHT_TIMEOUTS.perfDrag });
  const start = Date.now() - t0;
  const lat: number[] = [];
  for (let i = 0; i < 12; i++) {
    const s = Date.now();
    await page.mouse.move(a.x + 60, a.y + 30 + i * 37);
    await page.evaluate(
      () =>
        new Promise((r) => {
          requestAnimationFrame(() => r(null));
        }),
    );
    lat.push(Date.now() - s);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
  console.log(`PERF plan board: start ${start} ms, moves ${lat.join(",")} ms`);
});
