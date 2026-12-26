/**
 * ARENA STATS' CHANCES READ THE LIST THE PLAYER HAS OPEN IN THE GAME. While
 * no routine plays, the tab asks whether Classic Arena is on the game's
 * screen and reads its list when it is — a read that never opens the arena
 * (`arena_board` opens it, and is never called here). Once the screen
 * closes, the tab keeps that list as the last one, and says where it came
 * from.
 */
import { expect, test, type Page } from "./fixtures";
import { afterCalls, byArg, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { openPage, openViewTab } from "./nav";
import { layoutSettled } from "./settle";

test.use({ pageClock: true });

const LIST_AT = 1_800_000_000_000;
const board = {
  kind: "classic",
  enemies: [0, 1, 2].map((row) => ({
    row,
    userId: 900 + row,
    name: `Shown Enemy ${row + 1}`,
    clan: "TAG",
    teamPower: 120_000,
    accountPower: 3_000_000,
    status: "none",
    playable: true,
    teams: [[7500 + row, 3560 + row, 9000 + row, 4100 + row]],
  })),
  freeRefresh: false,
  freeRefreshIn: "12m 30s",
  freeRefreshSecs: 750,
  refreshedMs: LIST_AT,
  refreshGems: 40,
  tokens: 10,
};

const calls = async (page: Page, cmd: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === cmd).length;

const step = (id: string, teamIds: number[]) => ({ id, k: "arena", kind: "classic", teamIds });

async function openChances(
  page: Page,
  shown: unknown,
  more: {
    routines?: unknown;
    overrides?: Record<string, unknown>;
    play?: boolean;
    arenaLog?: unknown;
  } = {},
) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: more.arenaLog ?? null,
        routines: more.routines ?? null,
        legLog: { legs: {} },
      }),
      arena_saved_teams: [
        { id: 201, name: "Speed", position: 1, heroIds: [60, 61] },
        { id: 202, name: "Tank", position: 2, heroIds: [62, 63] },
      ],
      arena_shown: shown,
      arena_board_shown: board,
      arena_free_refresh: { refreshedMs: LIST_AT, secs: 700 },
      place_gate: { open: true, level: null },
      background_state: { active: false },
      ...more.overrides,
    },
  });
  await page.goto("/");
  if (more.play) {
    await openPage(page, "Routine");
    await page.getByRole("button", { name: "Play", exact: true }).click();
  }
  await openPage(page, "Arena stats");
  await openViewTab(page, "Chances");
}

test("the list open in the game shows with its chances, and stays once the screen closes", async ({
  page,
}) => {
  // Open at the first look, closed from the next one on.
  await openChances(page, afterCalls(1, true, false));
  const source = page.getByTestId("chances-source");
  await expect(source).toHaveText("The list open in the game now");
  await expect(page.getByText("Shown Enemy 1", { exact: true }).first()).toBeVisible();
  // No arena step: the chances of every saved team, so each enemy has one.
  await expect(page.getByText(/^\d+%$/).first()).toBeVisible();

  await page.clock.runFor(3_500);
  await expect(source).toHaveText(/^The list last open in the game, /);
  await expect(page.getByText("Shown Enemy 1", { exact: true }).first()).toBeVisible();
  // Read once, and never by opening the arena.
  expect(await calls(page, "arena_board_shown")).toBe(1);
  expect(await calls(page, "arena_board")).toBe(0);
});

test("a new list in the arena still open replaces the one shown", async ({ page }) => {
  const next = {
    ...board,
    refreshedMs: LIST_AT + 1,
    enemies: board.enemies.map((e) => ({ ...e, name: e.name.replace("Shown", "Newer") })),
  };
  await openChances(page, true, {
    overrides: {
      arena_board_shown: afterCalls(1, board, next),
      arena_free_refresh: { refreshedMs: LIST_AT + 1, secs: 700 },
    },
  });
  await expect(page.getByText("Shown Enemy 1", { exact: true }).first()).toBeVisible();
  await page.clock.runFor(3_500);
  await expect(page.getByText("Newer Enemy 1", { exact: true }).first()).toBeVisible();
});

test("no arena open in the game: nothing is read, and the tab says how to get a list", async ({
  page,
}) => {
  await openChances(page, false);
  await expect(page.getByText(/^No enemy list yet\. Open Classic Arena/)).toBeVisible();
  await page.clock.runFor(3_500);
  await expect.poll(() => calls(page, "arena_shown")).toBeGreaterThan(1);
  expect(await calls(page, "arena_board_shown")).toBe(0);
  expect(await calls(page, "arena_board")).toBe(0);
});

test("while no routine plays, each enemy shows every routine's teams, named by their routine", async ({
  page,
}) => {
  await openChances(page, true, {
    routines: {
      list: [
        { id: "r1", name: "Daily", steps: [step("s1", [201])] },
        { id: "r2", name: "Weekly", steps: [step("s2", [202, 201])] },
      ],
      currentId: "r1",
    },
  });
  await expect(page.getByTestId("chances-source")).toHaveText("The list open in the game now");
  const card = page.getByText("Shown Enemy 1", { exact: true }).first().locator("xpath=../../..");
  // The picked routine's team bare, the other routine's by its name, each once.
  await expect(card.getByText(/^Speed · \d+%$/)).toHaveCount(1);
  await expect(card.getByText(/^Tank \(Weekly\) · \d+%$/)).toHaveCount(1);
  await expect(page.getByText("No ticked team can play")).toHaveCount(0);
});

test("while a routine plays, each enemy still shows every routine's teams, and the step's say", async ({
  page,
}) => {
  await openChances(page, false, {
    routines: {
      list: [
        { id: "r1", name: "Daily", steps: [{ ...step("s1", [201]), maxTeamPower: 150_000 }] },
        { id: "r2", name: "Weekly", steps: [step("s2", [202])] },
      ],
      currentId: "r1",
    },
    overrides: {
      arena_board: {
        ...board,
        enemies: board.enemies.map((e, i) => (i === 2 ? { ...e, teamPower: 900_000 } : e)),
      },
      // The step stands before its first battle: the list stays up.
      arena_open_enemy: slow(null, 600_000),
    },
    play: true,
  });
  await expect(page.getByTestId("chances-source")).toHaveText("The list the routine plays now");
  const card = (n: number) =>
    page.getByText(`Shown Enemy ${n}`, { exact: true }).first().locator("xpath=../../..");
  for (const n of [1, 2]) {
    await expect(card(n).getByText(/^Speed · \d+%$/)).toHaveCount(1);
    await expect(card(n).getByText(/^Tank \(Weekly\) · \d+%$/)).toHaveCount(1);
  }
  // One enemy is next, with the playing step's own team.
  await expect(page.getByText("Next · Speed", { exact: true })).toHaveCount(1);
  // The step skips the strong one and says why; the other routine's team may play them.
  await expect(card(3).getByText("Team power over the limit")).toBeVisible();
  await expect(card(3).getByText(/^Tank \(Weekly\) · \d+%$/)).toHaveCount(1);
  await expect(card(3).getByText(/^Speed · /)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open Arena", exact: true })).toHaveCount(0);
});

test("with no list yet, a button opens the arena in the game", async ({ page }) => {
  await openChances(page, false);
  await page.getByRole("button", { name: "Open Arena", exact: true }).click();
  await expect.poll(() => calls(page, "arena_open")).toBe(1);
  // The press is the only way it opens: the looks never do.
  await page.clock.runFor(3_500);
  expect(await calls(page, "arena_open")).toBe(1);
});

test("a spinner turns beside the button from the press until the list is in", async ({ page }) => {
  await openChances(page, afterCalls(1, false, true), {
    overrides: {
      arena_open: slow(null, 1_000),
      arena_board_shown: slow(board, 1_000),
    },
  });
  const open = page.getByRole("button", { name: "Open Arena", exact: true });
  const waiting = page.getByRole("status").filter({ hasText: "Reading the enemy list" });
  await expect(open).toBeEnabled();
  await expect(waiting).toHaveCount(0);
  const before = await open.boundingBox();
  await open.click();
  await expect(waiting).toBeVisible();
  expect(await open.boundingBox()).toEqual(before);
  await expect(open).toBeDisabled();
  await expect.poll(() => calls(page, "arena_open")).toBe(1);
  // Opened: the list is read, and the spinner still turns.
  await page.clock.runFor(1_100);
  await expect.poll(() => calls(page, "arena_board_shown")).toBe(1);
  await expect(waiting).toBeVisible();
  await page.clock.runFor(1_100);
  await expect(page.getByText("Shown Enemy 1").first()).toBeVisible();
  await expect(waiting).toHaveCount(0);
});

test("a list read after Open Arena names each enemy's clan: the tag and its full name", async ({
  page,
}) => {
  const named = {
    ...board,
    enemies: board.enemies.map((e) => ({ ...e, clanName: "Made Up Clan" })),
  };
  await openChances(page, afterCalls(1, false, true), {
    overrides: { arena_board_shown: named },
  });
  await page.getByRole("button", { name: "Open Arena", exact: true }).click();
  const row = page.getByText("Shown Enemy 1", { exact: true }).first().locator("xpath=..");
  await expect(row.getByTestId("clan-tag")).toHaveText("[TAG]");
  await expect(row.getByTestId("clan-name")).toHaveText("Made Up Clan");
});

test("the arena's button is dimmed while a routine plays, and says why", async ({ page }) => {
  await openChances(page, false, {
    routines: { list: [{ id: "r1", name: "Daily", steps: [step("s1", [201])] }], currentId: "r1" },
    // The step stands at the list it never gets: the routine keeps playing.
    overrides: { arena_board: slow(null, 600_000) },
    play: true,
  });
  const open = page.getByRole("button", { name: "Open Arena", exact: true });
  await expect(open).toBeDisabled();
  await open.locator("xpath=..").hover();
  await expect(page.getByText(/^A battle or a routine is playing\./)).toBeVisible();
  expect(await calls(page, "arena_open")).toBe(0);
});

test("a click on an enemy explains your best team, and a click on another team explains that one", async ({
  page,
}) => {
  await openChances(page, true, {
    routines: {
      list: [
        { id: "r1", name: "Daily", steps: [step("s1", [201])] },
        { id: "r2", name: "Weekly", steps: [step("s2", [202])] },
      ],
      currentId: "r1",
    },
  });
  const NAMES: Record<string, string> = { "201": "Speed", "202": "Tank" };
  const enemy = page.getByText("Shown Enemy 2", { exact: true }).first();
  await enemy.click();
  const card = enemy.locator("xpath=../../..");
  const teams = card.locator("[data-team]");
  await expect(teams).toHaveCount(2);
  // The best team (listed first) is picked, and "Why this battle" explains it.
  await expect(teams.first()).toHaveAttribute("aria-pressed", "true");
  const best = NAMES[(await teams.first().getAttribute("data-team"))!]!;
  const other = NAMES[(await teams.last().getAttribute("data-team"))!]!;
  await expect(page.getByText(`${best}, against anyone`)).toBeVisible();
  await expect(page.getByText(`${other}, against anyone`)).toHaveCount(0);

  await teams.last().click();
  await expect(teams.last()).toHaveAttribute("aria-pressed", "true");
  await expect(teams.first()).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(`${other}, against anyone`)).toBeVisible();
  await expect(page.getByText(`${best}, against anyone`)).toHaveCount(0);
  // Each team is its champions' faces.
  await expect(teams.first().locator("[data-portrait]")).toHaveCount(2);
});

test("an enemy's clan and account power stand beside the name only where it fits", async ({
  page,
}) => {
  await openChances(page, true);
  const name = page.getByText("Shown Enemy 1", { exact: true }).first();
  await expect(name).toBeVisible();
  await expect(page.getByText("[TAG]", { exact: true }).first()).toBeVisible();
  // The line clips at its own bottom: the power shows when it sits on it.
  const fit = () =>
    name.evaluate((e) => {
      // The list redraws on its poll: a name swapped out under the read is
      // read again.
      if (!e.parentElement) return null;
      const line = e.parentElement.getBoundingClientRect();
      const n = e.getBoundingClientRect();
      return {
        nameWhole: n.bottom <= line.bottom + 0.5,
        powerShown: [...e.parentElement.children].slice(1).every((o) => {
          const r = o.getBoundingClientRect();
          return r.top < line.bottom && r.right <= line.right + 0.5;
        }),
      };
    });
  await expect.poll(fit).toEqual({ nameWhole: true, powerShown: true });
  // Narrow: the power drops out, the name keeps the line.
  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(fit).toEqual({ nameWhole: true, powerShown: false });
});

test("an enemy on the Avoided enemies list says so on their card", async ({ page }) => {
  const second = board.enemies[1]!;
  await openChances(page, true, {
    arenaLog: {
      battles: [],
      gems: [],
      avoided: [
        {
          kind: "classic",
          enemyId: second.userId,
          name: second.name,
          teams: second.teams,
          power: second.teamPower,
          lostAtMs: LIST_AT - 60_000,
          losses: 1,
          byHand: false,
        },
      ],
    },
  });
  const card = (name: string) =>
    page.getByText(name, { exact: true }).first().locator("xpath=../../..");
  await expect(card("Shown Enemy 2").getByText("Avoided", { exact: true })).toBeVisible();
  await expect(card("Shown Enemy 1").getByText("Avoided", { exact: true })).toHaveCount(0);
});

test("Play in Why this battle plays its team against that enemy only, once, its step's way", async ({
  page,
}) => {
  // Each team's step plays it its own way: the press names that way.
  // Best move, left on a step from before, plays the game's Auto in PvP.
  const WAY: Record<string, string> = { "201": "Battle plan", "202": "Auto battle" };
  await openChances(page, true, {
    routines: {
      list: [
        { id: "r1", name: "Daily", steps: [{ ...step("s1", [201]), ways: { "201": "plan" } }] },
        { id: "r2", name: "Weekly", steps: [{ ...step("s2", [202]), ways: { "202": "auto" } }] },
      ],
      currentId: "r1",
    },
    // The run holds while the teams go on: the battle has begun.
    overrides: {
      arena_board: board,
      arena_open_enemy: null,
      arena_select_teams: slow([], 600_000),
    },
  });
  const enemy = page.getByText("Shown Enemy 2", { exact: true }).first();
  await enemy.click();
  const teams = enemy.locator("xpath=../../..").locator("[data-team]");
  await expect(teams).toHaveCount(2);
  const best = (await teams.first().getAttribute("data-team"))!;
  await expect(page.getByRole("button", { name: WAY[best], exact: true })).toBeVisible();
  // The other team, not the best: Play plays the one picked, its step's way.
  const other = Number(await teams.last().getAttribute("data-team"));
  await teams.last().click();
  await page.getByRole("button", { name: WAY[String(other)], exact: true }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "arena_open_enemy")
        .map((c) => c.args),
    )
    .toEqual([{ kind: "classic", userId: board.enemies[1]!.userId }]);
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "arena_select_teams")
        .map((c) => c.args.ids),
    )
    .toEqual([[other]]);
  // The run's own list now: the others are not this battle, and the press
  // is gone while it plays.
  await expect(page.getByText("Not this battle").first()).toBeVisible();
  await expect(page.getByRole("button", { name: WAY[String(other)], exact: true })).toHaveCount(0);
});

// Which box scrolls is the size class's choice (`docs/ui-rules.md`, "One
// vertical scrollbar in a stack"): from the medium class up the list scrolls
// in its card beside Why this battle and the page never does, however few
// lanes a short window would pack; a narrow window stacks them and the page
// scrolls.
test("the enemy list keeps one scroll owner per size class", async ({ page }) => {
  await openChances(page, true);
  await expect(page.getByText("Shown Enemy 1", { exact: true }).first()).toBeVisible();
  const owner = () =>
    page.evaluate(() => {
      const list = document.querySelector<HTMLElement>("[data-fit]")!;
      const body = document.querySelector<HTMLElement>("[data-page-body]")!;
      const cards = [...list.closest(".MuiPaper-root")!.parentElement!.children].map((c) =>
        Math.round(c.getBoundingClientRect().top),
      );
      return {
        fit: list.dataset.fit,
        sideBySide: cards[0] === cards[1],
        pageScrolls: body.scrollHeight > body.clientHeight + 1,
      };
    });
  // Two sizes of the expanded class: 1536×824 and the short 1280×680.
  for (const size of [
    { width: 1536, height: 824 },
    { width: 1280, height: 680 },
  ]) {
    await page.setViewportSize(size);
    // The list refits once the window's new size has reached its observer.
    await layoutSettled(page);
    await expect.poll(owner, { message: `${size.width}x${size.height}` }).toEqual({
      fit: "fit",
      sideBySide: true,
      pageScrolls: false,
    });
  }
  await page.setViewportSize({ width: 680, height: 800 });
  await layoutSettled(page);
  await expect.poll(owner).toMatchObject({ fit: "grow", sideBySide: false });
});
