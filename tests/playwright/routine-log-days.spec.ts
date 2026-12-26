/**
 * THE LOG'S DAYS: the Routine page's log steps back to the days before —
 * a past day lists its own battles and notes, and its times read as clocks.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test } from "./fixtures";
import { byArg, DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";
import { expectDarkGround, picture } from "./shot";

// A zone ahead of UTC: a game day (midnight UTC to midnight UTC) then spans
// two calendar days, and every row before local midnight read "yesterday"
// against the day's end although it was the day the card names.
test.use({ timezoneId: "Europe/Berlin" });

// Midday of yesterday's game day (days start at midnight UTC).
const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
const yesterday = today - DAY_MS / 2;
/** The page's clock starts at midday of today's game day: a battle minutes
 *  old is today's, also when the suite runs just after midnight UTC. */
const NOW = today + DAY_MS / 2;
test.beforeEach(({ page }) => page.clock.install({ time: NOW }));

test("the log steps back to yesterday and forward again", async ({ page }) => {
  const battle = {
    id: "b1",
    kind: "classic",
    atMs: yesterday,
    enemyId: 101,
    enemyName: "Yesterday's Enemy",
    enemyTeams: [[3560, 9000]],
    enemyPower: 300_000,
    enemyAccountPower: 5_000_000,
    teams: [{ id: 201, name: "Speed" }],
    myPower: 870_000,
    won: true,
    points: 8,
    rounds: [],
    chance: 0.6,
    tryN: 1,
    how: "auto",
  };
  const routines = {
    list: [
      {
        id: "r1",
        name: "Daily",
        steps: [
          { id: "s1", k: "clanBoss" },
          { id: "s2", k: "arena", kind: "classic", teamIds: [201] },
        ],
      },
    ],
    currentId: "r1",
  };
  const legLog = {
    legs: {
      s1: [{ atMs: yesterday + 60_000, text: "No key left. The step is done.", heroIds: [] }],
    },
  };
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [
            battle,
            // A newer battle that kept its reasons.
            {
              ...battle,
              id: "b10",
              atMs: NOW - 30_000,
              enemyId: 110,
              enemyName: "Kept Enemy",
              chance: 0.7,
              why: [{ p: 0.7, n: 3, plusMinus: 10, parts: [{ k: "usual", p: 0.7, n: 3 }] }],
            },
          ],
          avoided: [],
          gems: [],
        },
        routines,
        legLog,
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await expect(page.getByText("Today, every step")).toBeVisible();
  await expect(page.getByText("Yesterday's Enemy")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Day after" })).toBeDisabled();

  // The camera pictures the day's whole list, on the app's dark ground.
  const listHeight = (await page.getByTestId("leg-log").boundingBox())!.height;
  const shot = await picture(page, /picture of this day's list/);
  expectDarkGround(shot.corner);
  expect(shot.height).toBeGreaterThanOrEqual(listHeight);

  await page.getByRole("button", { name: "Day before" }).click();
  await expect(page.getByText("Yesterday, every step")).toBeVisible();
  await expect(page.getByText("Yesterday's Enemy")).toBeVisible();
  await expect(page.getByText("No key left. The step is done.")).toBeVisible();
  // Each row's chip is its step's letters, the full name on hover.
  const log = page.getByTestId("leg-log");
  await expect(log.getByText("DL", { exact: true })).toBeVisible();
  await expect(log.getByText("CA", { exact: true })).toBeVisible();
  await log.getByText("DL", { exact: true }).hover();
  // By its text: the camera's own "Saved" hover may still be closing.
  await expect(page.getByRole("tooltip").filter({ hasText: "Demon Lord" })).toBeVisible();
  // The card names the day: every row reads its clock, never "yesterday".
  await expect(page.getByTestId("leg-log")).not.toContainText("yesterday");
  // Nothing older: the way back is shut.
  await expect(page.getByRole("button", { name: "Day before" })).toBeDisabled();

  await page.getByRole("button", { name: "Day after" }).click();
  await expect(page.getByText("Today, every step")).toBeVisible();
  await expect(page.getByText("Yesterday's Enemy")).toHaveCount(0);

  // The calendar: a day with something on it is a button; the rest are not.
  await page.getByRole("button", { name: "Pick a day" }).click();
  const grid = page.getByRole("grid");
  // It opens on today's month; yesterday may be the month before.
  if (new Date(today).getUTCDate() === 1)
    await page.getByRole("button", { name: "Month before" }).click();
  const day = String(new Date(yesterday).getUTCDate());
  await grid.getByRole("button", { name: day, exact: true }).click();
  await expect(page.getByText("Yesterday, every step")).toBeVisible();
});

// The calendar's week starts where the date words' locale does (`timeLocale`):
// Settings' Clock moves it with them, whatever the system's region. An
// English app with a 24-hour clock writes dates the German way and starts
// on Monday; with a 12-hour clock the US way, on Sunday. The browser's
// locale is the other one each time, so it is not what decides. The first
// day of the month sits under its own weekday.
for (const [clock, system, dates, first] of [
  ["h23", "en-US", "en-DE-u-hc-h23", "Mon"],
  ["h12", "en-GB", "en-US-u-hc-h12", "Sun"],
] as const) {
  test.describe(clock, () => {
    test.use({ locale: system });
    test(`the calendar's week starts on ${first}`, async ({ page }) => {
      const config = DEFAULT_RESPONSES.get_config as { appearance: Record<string, string> };
      await mockTauri(page, {
        overrides: {
          get_config: { ...config, appearance: { ...config.appearance, clock } },
          store_load_family: byArg("family", {
            arenaLog: { battles: [], avoided: [], gems: [] },
            routines: {
              list: [{ id: "r1", name: "Daily", steps: [{ id: "s1", k: "clanBoss" }] }],
              currentId: "r1",
            },
            legLog: { legs: {} },
          }),
        },
      });
      await page.goto("/");
      await openPage(page, "Routine");
      await page.getByRole("button", { name: "Pick a day" }).click();
      const cells = page.getByRole("grid").locator(":scope > *");
      await expect(cells.first()).toHaveText(first);
      // Seven heads, then the blanks before the 1st: the 1st's column is its weekday.
      const lead = await cells.evaluateAll((els) =>
        els.slice(7).findIndex((el) => el.textContent === "1"),
      );
      const weekday = new Intl.DateTimeFormat(dates, { weekday: "short", timeZone: "UTC" }).format(
        Date.UTC(new Date(today).getUTCFullYear(), new Date(today).getUTCMonth(), 1),
      );
      await expect(cells.nth(lead % 7)).toHaveText(weekday);
    });
  });
}

test("a battle's win chance shows why it was picked on its glyph's hover", async ({ page }) => {
  const battle = {
    id: "b9",
    kind: "classic",
    atMs: NOW - 60_000,
    enemyId: 109,
    enemyName: "Clicked Enemy",
    enemyTeams: [[3560, 9000]],
    enemyPower: 300_000,
    enemyAccountPower: 5_000_000,
    teams: [{ id: 201, name: "Speed" }],
    myPower: 870_000,
    won: true,
    points: 8,
    rounds: [],
    chance: 0.6,
    tryN: 1,
    how: "auto",
  };
  await mockTauri(page, {
    overrides: {
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: [60, 61] }],
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [
            battle,
            // A newer battle that kept its reasons.
            {
              ...battle,
              id: "b10",
              atMs: NOW - 30_000,
              enemyId: 110,
              enemyName: "Kept Enemy",
              chance: 0.7,
              why: [{ p: 0.7, n: 3, plusMinus: 10, parts: [{ k: "usual", p: 0.7, n: 3 }] }],
            },
          ],
          avoided: [],
          gems: [],
        },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s2", k: "arena", kind: "classic", teamIds: [201] }],
            },
          ],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const log = page.getByTestId("leg-log");
  // A row opens in place; its chance is words, and its glyph's hover is why.
  await log.getByText("Clicked Enemy").click();
  await expect(log.getByRole("img", { name: "Win chance 60%", exact: true }).last()).toBeVisible();
  await expect(log.getByRole("button", { name: /^Win chance/ })).toHaveCount(0);
  await log.getByTestId("chance-why").hover();
  const why = page.getByTestId("battle-why");
  await expect(why).toBeVisible();
  // It kept no reasons: worked out again, and the hover says so.
  await expect(why.getByText(/^No reasons were saved for this battle\./)).toBeVisible();
  await expect(why.getByText("When it played, the chance was 60%.")).toBeVisible();
  // Nothing moved: the page is still the Routine.
  await expect(page.locator("[data-view=routine]")).toHaveCount(1);

  // A battle that kept its reasons shows them as they were.
  await page.mouse.move(0, 0);
  await expect(why).toHaveCount(0);
  await log.getByText("Kept Enemy").click();
  await log.getByTestId("chance-why").hover();
  await expect(why).toBeVisible();
  await expect(why.getByText(/^No reasons were saved/)).toHaveCount(0);
  await expect(why.getByText("When it played, the chance was")).toHaveCount(0);
});

test("the camera pictures the whole day, rows not yet scrolled to included", async ({ page }) => {
  // More battles than the list draws at once (a page of 30).
  const battles = Array.from({ length: 40 }, (_, i) => ({
    id: `b${i}`,
    kind: "classic",
    atMs: NOW - (i + 1) * 60_000,
    enemyId: 300 + i,
    enemyName: `Enemy ${i}`,
    enemyTeams: [[3560, 9000]],
    enemyPower: 300_000,
    enemyAccountPower: 5_000_000,
    teams: [{ id: 201, name: "Speed" }],
    myPower: 870_000,
    won: true,
    points: 8,
    rounds: [],
    chance: 0.6,
    tryN: 1,
    how: "auto",
  }));
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles, avoided: [], gems: [] },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s2", k: "arena", kind: "classic", teamIds: [201] }],
            },
          ],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const log = page.getByTestId("leg-log");
  await expect(log.getByText("Enemy 0", { exact: true })).toBeVisible();
  // Not scrolled: the last rows are not drawn yet.
  await expect(log.getByText("Enemy 39", { exact: true })).toHaveCount(0);
  const drawnHeight = (await log.boundingBox())!.height;
  const shot = await picture(page, /picture of this day's list/);
  // All 40 rows: a third more than the 30 drawn.
  expect(shot.height).toBeGreaterThan(drawnHeight * 1.2);
  // And the list goes back to a page at a time.
  await expect(log.getByText("Enemy 39", { exact: true })).toHaveCount(0);
});

test("the day's list filters by step and by won, lost or note", async ({ page }) => {
  const battle = (i: number, won: boolean) => ({
    id: `f${i}`,
    kind: "classic",
    atMs: NOW - (i + 1) * 60_000,
    enemyId: 400 + i,
    enemyName: `${won ? "Beaten" : "Lost to"} ${i}`,
    enemyTeams: [[3560, 9000]],
    enemyPower: 300_000,
    enemyAccountPower: 5_000_000,
    teams: [{ id: 201, name: "Speed" }],
    myPower: 870_000,
    won,
    points: won ? 8 : -3,
    rounds: [],
    chance: 0.6,
    tryN: 1,
    how: "auto",
  });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [battle(0, true), battle(1, false)], avoided: [], gems: [] },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [
                { id: "s1", k: "clanBoss" },
                { id: "s2", k: "arena", kind: "classic", teamIds: [201] },
              ],
            },
          ],
          currentId: "r1",
        },
        legLog: {
          legs: { s1: [{ atMs: NOW - 30_000, text: "No key left.", heroIds: [] }] },
        },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const log = page.getByTestId("leg-log");
  await expect(log.getByText("Beaten 0")).toBeVisible();
  await expect(page.getByText("3 rows")).toBeVisible();

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const row = (label: string) =>
    page.locator("div", { has: page.getByText(label, { exact: true }) }).last();
  // Lost only: the won battle and the note go.
  await row("Kind").getByRole("button", { name: "Lost", exact: true }).click();
  await expect(page.getByText("1 of 3 rows")).toBeVisible();
  await expect(log.getByText("Lost to 1")).toBeVisible();
  await expect(log.getByText("Beaten 0")).toHaveCount(0);
  await expect(log.getByText("No key left.")).toHaveCount(0);
});
