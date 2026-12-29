/**
 * The header's Routine pill: hidden while the account has no routine, shown
 * once it has one, plays the routine picked on the Routine page, and holds
 * the pill row still between idle and playing (a press never moves a control).
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { acceptConfirm } from "./confirm";
import { addStep } from "./menus";
import { expect, test, type Locator, type Page } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  DEFAULT_RESPONSES,
  distinctHeroes,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

const QUEST = { progress: "0/5", ready: false };

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) };
};

/** A Live Arena team, the stored `routines`, and a leg that keeps looking
 *  for an enemy, so a routine started stays playing. */
const liveArenaMock = (routines: unknown, overrides: Record<string, unknown> = {}) => ({
  overrides: {
    ...distinctHeroes(),
    store_get: storeWithTeams(
      { t1: teamOf([60, 61], { name: "Live", battle: { place: { t: "liveArena" } } }) },
      { athelTypeId: ATHEL_DISTINCT },
    ),
    store_load_family: byArg("family", { arenaLog: null, routines }),
    place_gate: { open: true, level: null },
    background_state: { active: false },
    live_arena_claim: 0,
    live_arena_state: {
      open: true,
      timer: "2h",
      timerSecs: 7_200,
      tokens: 3,
      dailyBattles: QUEST,
      wins: QUEST,
      ready: 0,
      periods: [],
    },
    live_arena_find: slow("noOpponent", 60_000),
    ...overrides,
  },
});

/** One stored routine "Daily", one Live Arena step, ending as `shutdownOn` says. */
const daily = (shutdownOn?: string[]) => ({
  list: [{ id: "r1", name: "Daily", steps: [{ id: "s1", k: "liveArena" }], shutdownOn }],
  currentId: "r1",
});

/** The pill's glyph draws play or pause: the drawing it shows now. */
const pillGlyph = (pill: Locator) => () => pill.locator("svg path").first().getAttribute("d");

/** Presses the idle pill: it plays at once, with no question about the shutdown. */
const pressPlaysWithoutAsking = async (page: Page) => {
  const pill = page.getByRole("button", { name: "Routine run" });
  const glyph = pillGlyph(pill);
  const play = await glyph();
  await pill.click();
  await expect.poll(glyph).not.toBe(play);
  await expect(page.getByRole("dialog", { name: "Start the routine?" })).toHaveCount(0);
};

test("the Routine pill appears with a routine, plays it and holds the row still", async ({
  page,
}) => {
  await mockTauri(page, liveArenaMock(null));
  await page.goto("/");
  const pill = page.getByRole("button", { name: "Routine run" });
  await expect(page.getByRole("button", { name: "Optimizer run" })).toBeVisible();
  await expect(pill).toHaveCount(0);

  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Live Arena");
  await page.getByRole("dialog").getByRole("button", { name: "Save step" }).click();
  // Seen from another page the pill is there, idle.
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute("aria-pressed", "false");

  const row = async () => [
    await box(pill),
    await box(page.getByRole("button", { name: "Optimizer run" })),
  ];
  const before = await row();
  const glyph = pillGlyph(pill);
  const play = await glyph();

  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await expect.poll(glyph).not.toBe(play);
  expect(await row()).toEqual(before);

  // Pressing again pauses; the play glyph returns.
  await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect.poll(glyph).toBe(play);
  expect(await row()).toEqual(before);
});

const SHUTDOWN_SWITCH = "Shut down the PC when the routine ends";

test("the pill plays the routine as the Routine page just left it", async ({ page }) => {
  // The shutdown switch turned off on the Routine
  // page, the pill pressed there still asked about the shutdown — it held
  // its own copy of the routines, read before the change.
  await mockTauri(page, liveArenaMock(daily(["done"])));
  await page.goto("/");
  await openPage(page, "Routine");
  const shutdown = page.getByRole("switch", { name: SHUTDOWN_SWITCH });
  await expect(shutdown).toBeChecked();
  await shutdown.click();
  await expect(shutdown).not.toBeChecked();

  // Still on the Routine page: the pill plays at once, with no question.
  await pressPlaysWithoutAsking(page);
});

test("an agent's routine.save shows on the open Routine page and plays from the pill", async ({
  page,
}) => {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(
    page,
    liveArenaMock(daily(["done"]), {
      get_config: {
        ...base,
        agent: { ...(base.agent as object), enabled: true, allow_write: true },
      },
    }),
  );
  await page.goto("/");
  await openPage(page, "Routine");
  const shutdown = page.getByRole("switch", { name: SHUTDOWN_SWITCH });
  await expect(shutdown).toBeChecked();

  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: {
      name: "ruestmeister.call",
      arguments: {
        name: "routine.save",
        args: {
          routines: daily([]),
        },
      },
    },
    elicit: false,
  });
  await expect(shutdown).not.toBeChecked();

  await pressPlaysWithoutAsking(page);
});

test("right after the app starts, the pill plays the stored routine on its first press", async ({
  page,
}) => {
  await mockTauri(page, liveArenaMock(daily()));
  await page.goto("/");
  // No page has read the account yet: the pill still offers play, and plays.
  const pill = page.getByRole("button", { name: "Routine run" });
  await expect(pill).toBeEnabled();
  const glyph = pillGlyph(pill);
  const play = await glyph();
  expect(play).toBeTruthy();
  await pill.click();
  await expect.poll(glyph).not.toBe(play);
});

test("Play later… plays the routine once at the time set, and can be called off", async ({
  page,
}) => {
  // A right-click or the caret on Play sets the time
  // the routine starts this once.
  await page.clock.install({ time: new Date(2026, 11, 15, 14, 30) });
  await mockTauri(page, liveArenaMock(daily()));
  await page.goto("/");
  await openPage(page, "Routine");
  const line = page.getByText(/^Waiting to play Daily at /);
  const setAt = async (time: string) => {
    await page.getByRole("button", { name: "Routine menu" }).click();
    await page.getByRole("menuitem", { name: /^Play later…/ }).click();
    const dialog = page.getByRole("dialog", { name: "Play Daily later" });
    await dialog.getByRole("textbox", { name: "Time" }).fill(time);
    await expect(dialog.getByText("Today", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Set" }).click();
    await expect(dialog).toHaveCount(0);
  };

  await setAt("15:00");
  await expect(line).toBeVisible();
  // The right-click on Play opens the same menu, and calls it off.
  await page.getByRole("button", { name: "Play", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Don't play Daily at / }).click();
  await expect(line).toHaveCount(0);

  await setAt("15:00");
  await expect(line).toBeVisible();
  const pill = page.getByRole("button", { name: "Routine run" });
  const glyph = pillGlyph(pill);
  const play = await glyph();
  await page.clock.fastForward("31:00");
  await expect.poll(glyph).not.toBe(play);
  await expect(page.getByText(/^Playing step 1 of 1/)).toBeVisible();
  await expect(line).toHaveCount(0);
});

test("Play later… takes seconds and a wait, and counts down without moving Play", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 15, 14, 30) });
  await mockTauri(page, liveArenaMock(daily()));
  await page.goto("/");
  await openPage(page, "Routine");
  const play = page.getByRole("button", { name: "Play", exact: true });
  const before = await play.boundingBox();
  const open = async () => {
    await page.getByRole("button", { name: "Routine menu" }).click();
    await page.getByRole("menuitem", { name: /^Play later…/ }).click();
    return page.getByRole("dialog", { name: "Play Daily later" });
  };

  let dialog = await open();
  await dialog.getByRole("textbox", { name: "Time" }).fill("15:00:30");
  await dialog.getByRole("button", { name: "Set" }).click();
  await expect(page.getByText(/^Waiting to play Daily at 0?3:00:30|15:00:30/)).toBeVisible();
  await expect(page.getByText(/^30m \d\ds left$/)).toBeVisible();
  expect(await play.boundingBox()).toEqual(before);

  dialog = await open();
  await dialog.getByRole("button", { name: "After a wait" }).click();
  const field = (name: string) => dialog.getByRole("group", { name }).getByRole("spinbutton");
  await field("Hours").fill("0");
  await expect(dialog.getByRole("button", { name: "Set" })).toBeDisabled();
  await field("Minutes").fill("1");
  await field("Seconds").fill("30");
  await dialog.getByRole("button", { name: "Set" }).click();
  await expect(page.getByText(/^01m \d\ds left$/)).toBeVisible();
  await page.clock.fastForward("01:31");
  await expect(page.getByText(/^Playing step 1 of 1/)).toBeVisible();
});

test("the pill says tomorrow for a start set for tomorrow, as the page does", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 15, 14, 30) });
  await mockTauri(page, liveArenaMock(daily()));
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Routine menu" }).click();
  await page.getByRole("menuitem", { name: /^Play later…/ }).click();
  const dialog = page.getByRole("dialog", { name: "Play Daily later" });
  await dialog.getByRole("textbox", { name: "Time" }).fill("09:00");
  await dialog.getByRole("button", { name: "Set" }).click();
  await expect(dialog).toHaveCount(0);
  const line = page.getByText(/^Waiting to play Daily tomorrow at /);
  await expect(line).toHaveCount(1);
  // The page's line, then the pill's hover with the same words.
  await page.getByRole("button", { name: "Routine run" }).hover();
  await page.clock.runFor(2_000);
  await expect(page.getByRole("tooltip")).toContainText("Waiting to play Daily tomorrow at");
});

test("ticked for a locked Windows, the routine's end may force the shutdown", async ({ page }) => {
  // The place is closed: the step cannot start, and the run is over at once.
  await mockTauri(
    page,
    liveArenaMock(daily(["done", "cantStart"]), {
      place_gate: { open: false, level: null },
      shutdown_pc: null,
    }),
  );
  await page.goto("/");
  await openPage(page, "Routine");
  const locked = page.getByRole("checkbox", { name: "Even when Windows is locked" });
  await expect(locked).not.toBeChecked();
  await locked.click();
  await expect(locked).toBeChecked();

  await page.getByRole("button", { name: "Play", exact: true }).click();
  // The end's question can stand before the start's has gone: each by its name.
  await page
    .getByRole("dialog", { name: "Start the routine?" })
    .getByRole("button", { name: "Start", exact: true })
    .click();
  await expect(page.getByRole("dialog", { name: "Shut down the PC?" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Start the routine?" })).toHaveCount(0);
  await acceptConfirm(page, "Shut down");
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).filter((c) => c.command === "shutdown_pc").map((c) => c.args),
    )
    .toEqual([{ forceIfLocked: true }]);

  // The switch off takes the tick with it.
  await page.getByRole("switch", { name: SHUTDOWN_SWITCH }).click();
  await expect(locked).not.toBeChecked();
  await expect(locked).toBeDisabled();
});
