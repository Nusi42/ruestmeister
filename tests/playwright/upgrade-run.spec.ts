/**
 * The upgrade run — the Gear screen's SECOND verb.
 *
 * Selling stages a set the player commits in game; upgrading is a run, because
 * the game upgrades one piece at a time and every step spends silver. What
 * these pin is the part that exists today — the PLAN:
 *
 *  - the target level is a GOAL: pieces under it are in the run, pieces at or
 *    above it are filtered out but stay on screen saying "already there";
 *  - the "never upgrade" tag is the ONLY thing that holds a piece back, and
 *    it says so. Upgrade asks once before taking a held piece along — the same
 *    lift a stage round offers.
 *    The sellfile's verdict deliberately does NOT hold:
 *    whether to spend silver on gear a sellfile would sell is the user's call
 * and upgrading is how you find out what a piece
 *    is worth;
 *  - the plan opens and reads freely — that spends nothing; Upgrade is one
 *    `upgrade_piece` call per piece.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { acceptConfirm, confirmDialog } from "./confirm";
import { expect, test, type Locator, type Page } from "./fixtures";
import { openPage } from "./nav";
import gameSurface from "../../src/gameSurface";
import {
  afterCommand,
  artifactRowsAt,
  byArg,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";

/** "Arena" is tag id 0 on a fresh account. */
const ARENA = 0;

/** The Gear screen reads the STORE; offline is the honest fixture (a live
 *  game's first auto-sync would re-read the pristine dump over the override). */
const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The default vault with piece 9001 knocked down to level 4, so one piece is
 *  genuinely upgradable and the other (still +16) is not. */
function vaultWithALowPiece(tags: Record<string, unknown> = {}): Record<string, unknown> {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const vault = dump.artifacts as { artifacts: { id: number; level: number }[] };
  for (const a of vault.artifacts) if (a.id === 9001) a.level = 4;
  dump.tags = tags;
  return dump;
}

async function openGear(page: Page, storeGet: unknown, extra: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: { bridge_health: OFFLINE, store_get: storeGet, ...extra },
  });
  await page.goto("/");
  await openPage(page, "Gear");
  await expect(page.getByText(/^2 (of 3 )?pieces/)).toBeVisible();
}

/** The Run toggle's option and the button that starts the run can share a
 *  name ("Sell and upgrade"): the toggle's buttons carry `aria-pressed`. */
function runMode(run: Locator, name: string) {
  return run.getByRole("button", { name, exact: true }).and(run.locator("[aria-pressed]"));
}
function runButton(run: Locator, name: string) {
  return run.getByRole("button", { name, exact: true }).and(run.locator(":not([aria-pressed])"));
}

/** Selects both fixture pieces and opens the run panel. */
async function openRun(page: Page) {
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Upgrade…" }).click();
  return page.getByRole("dialog").filter({ hasText: "Upgrade run" }).first();
}

test("the target is a goal: pieces under it run, pieces at it stay and say so", async ({
  page,
}) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  await expect(run).toBeVisible();

  // Target defaults to 12: the +4 piece is in the run, the +16 one is done.
  await expect(run.getByText("1 in run · 1 already there · 0 kept back")).toBeVisible();
  await expect(run.getByText("4 → 12")).toBeVisible();
  // Filtered, but NOT hidden — a piece vanishing is how a count loses trust.
  // `exact` because the summary line above quotes the same words.
  await expect(run.getByText("Already there", { exact: true })).toBeVisible();
});

test("a tag the user vetoed for upgrading holds its piece back", async ({ page }) => {
  await openGear(
    page,
    vaultWithALowPiece({ gear: { "9001": [ARENA] }, vetoes: { sell: [], upgrade: [ARENA] } }),
  );
  const run = await openRun(page);

  // The only upgradable piece carries the veto, so the run is empty and the
  // band says why in the user's own terms.
  await expect(run.getByText("1 in run")).toHaveCount(0);
  await expect(run.getByText("0 in run · 1 already there · 1 kept back")).toBeVisible();
  await expect(run.getByText("never upgrade")).toBeVisible();
});

/** The veto holds the run, and Upgrade lifts it the same way a stage round is
 *  lifted: one question, naming every held piece, before a coin is spent.
 * A veto stops what runs UNWATCHED — Mirror, which
 *  has nobody to ask — never a user reading the plan in front of them. */
test("Upgrade asks before upgrading a piece the user vetoed, and obeys yes", async ({ page }) => {
  await openGear(
    page,
    vaultWithALowPiece({ gear: { "9001": [ARENA] }, vetoes: { sell: [], upgrade: [ARENA] } }),
  );
  const run = await openRun(page);
  // Nothing is IN the run, yet Upgrade is live: the confirm can take the held
  // piece along, so a dead button would be a dead end.
  const start = run.getByRole("button", { name: "Upgrade", exact: true });
  await expect(start).toBeEnabled();
  await start.click();

  // The question names the piece in words (set, slot, rank, level — never
  // its id) and says why it was held, in the catalog's phrase.
  const ask = confirmDialog(page);
  await expect(ask).toBeVisible();
  await expect(ask.getByText(/\(rank \d+, level \d+\)/)).toBeVisible();
  await expect(ask.getByText(/9001/)).toHaveCount(0);
  await expect(ask.getByText(/Never upgrade/)).toBeVisible();

  await acceptConfirm(page, "Upgrade them anyway");
  // Answered yes: the held piece ran.
  await expect(run.getByText(/1,200 silver spent/)).toBeVisible();
});

/** No means "not those", not "not at all": the user already clicked Upgrade. */
test("declining the ask leaves the vetoed piece alone", async ({ page }) => {
  await openGear(
    page,
    vaultWithALowPiece({ gear: { "9001": [ARENA] }, vetoes: { sell: [], upgrade: [ARENA] } }),
  );
  const run = await openRun(page);
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  // Not `declineConfirm`: the run panel carries a Cancel of its own, so the
  // shared locator re-resolves to IT the moment the ask closes and waits for
  // the panel to disappear. Answer the ask by its own verb instead.
  const ask = confirmDialog(page);
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Upgrade them anyway" })).toHaveCount(0);

  // The run went ahead with what was left? — which here is nothing, so no
  // silver moved and the piece is still held. (The strip shows the spent
  // figure from the first paint, so "nothing moved" reads as zero.)
  await expect(run.getByText("0 silver spent · 0 levels gained")).toBeVisible();
  await expect(run.getByText("0 in run · 1 already there · 1 kept back")).toBeVisible();
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "upgrade_piece");
  expect(calls).toHaveLength(0);
});

/** With nothing held there is nothing to ask about — the run starts at once.
 *  A confirm on every Upgrade would be the kind of prompt users learn to click
 *  through, which is what makes the real one worth reading. */
test("a plan with nothing held starts without asking", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText(/1,200 silver spent/)).toBeVisible();
});

test("every level is reachable, not just the marked milestones", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  const slider = run.getByRole("slider", { name: "Level to reach" });
  await expect(slider).toHaveValue("12");

  // One step DOWN must land on 11 — the milestones are labels, not the only
  // stops. A `step={null}` slider would jump to 8 here.
  await slider.press("ArrowLeft");
  await expect(slider).toHaveValue("11");
  // …and the plan follows the target it was actually given.
  await expect(run.getByText("4 → 11")).toBeVisible();
});

/** The RECORD of past runs is the glyph beside Upgrade — a statistic about
 *  upgrading belongs to that verb, not to a nav entry — and its own button,
 *  never a right-click menu of one row. */
test("the glyph beside Upgrade opens the gear statistics", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Upgrade…" }).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: "Gear statistics…" }).click();

  const stats = page.getByRole("dialog").filter({ hasText: "Gear statistics" }).first();
  await expect(stats).toBeVisible();
  // Nothing recorded is a STATE, not a table of zeroes — and it says WHY it
  // is empty, since only the app's own runs feed it.
  await expect(stats.getByText(/Nothing yet/)).toBeVisible();
});

/** Nothing ticked means every shown piece: the button opens on an unticked
 *  screen and the plan lists all of it. */
test("with nothing selected, Upgrade plans against every shown piece", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  await page.getByRole("button", { name: "Upgrade…" }).click();
  const run = page.getByRole("dialog").filter({ hasText: "Upgrade run" }).first();
  await expect(run.getByText("1 in run · 1 already there · 0 kept back")).toBeVisible();
});

/** "Nothing ticked" means nothing at all. Ticks the filter hides are still
 *  picks: planning every shown piece then would spend silver on gear the user
 *  never chose. */
test("with every ticked piece hidden, Upgrade waits and says why", async ({ page }) => {
  const vault = vaultWithALowPiece();
  const { artifacts } = vault.artifacts as { artifacts: Record<string, unknown>[] };
  // A third piece, an accessory that could go up.
  artifacts.push({ ...artifacts[0], id: 9003, kindId: 7, level: 0 });
  await openGear(page, vault);
  const upgrade = page.getByRole("button", { name: "Upgrade…" });
  await page.getByText("+4", { exact: true }).click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await expect(page.getByText("+0", { exact: true })).toBeVisible();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(upgrade).toBeDisabled();
  await upgrade.locator("..").hover();
  // By its text: the hover of the control left behind may still be fading out.
  await expect(
    page.getByRole("tooltip", { name: "The filter hides every piece you selected.", exact: true }),
  ).toBeVisible();

  // The ticks are gone for good: every shown piece is the plan again.
  await page.getByRole("tab", { name: "Artifacts", exact: true }).click();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await expect(upgrade).toBeEnabled();
});

/** The record must stay reachable with NOTHING upgradable: the Upgrade button
 *  is disabled then, its glyph is not. "What did my past runs cost?" has
 *  nothing to do with the current screen. */
test("the gear statistics open even while Upgrade is disabled", async ({ page }) => {
  // The stock vault: both pieces already at +16, nothing to plan.
  await openGear(page, structuredClone(DEFAULT_RESPONSES.store_get));
  const upgrade = page.getByRole("button", { name: "Upgrade…" });
  await expect(upgrade).toBeDisabled();

  await page.getByRole("button", { name: "Gear statistics…" }).click();
  await expect(
    page.getByRole("dialog").filter({ hasText: "Gear statistics" }).first(),
  ).toBeVisible();
});

/** A record with history shows the totals and the roll distribution. The store
 *  family is frontend-shaped, so the fixture is the shape `gearStats.ts`
 *  writes — which also pins the tolerant decode against a real payload. */
test("a recorded account shows its totals and where the rolls landed", async ({ page }) => {
  const dump = vaultWithALowPiece();
  dump.gearStats = {
    silverSpent: 4210000,
    upgrades: 37,
    failures: 2,
    // slot | milestone | statKey — boots (4) at +12, SPD flat vs HP percent.
    rolls: { "4|12|4:flat": 9, "4|12|1:pct": 3, "1|4|2:pct": 1 },
    updatedMs: 1_700_000_000_000,
  };
  await openGear(page, dump);
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Gear statistics…" }).click();
  const stats = page.getByRole("dialog").filter({ hasText: "Gear statistics" }).first();

  await expect(stats.getByText("4,210,000")).toBeVisible();
  await expect(stats.getByText("37", { exact: true })).toBeVisible();
  // Every level at once: boots' 12 rolls, SPD holding 9 of them.
  await expect(stats.getByText("SPD", { exact: true })).toBeVisible();
  await expect(stats.getByText("75%", { exact: true })).toBeVisible();
  await expect(stats.getByText("12", { exact: true })).toBeVisible();
  await stats.getByText("75%", { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("9 of 12 rolls (75%)");
  // One level narrows the grid to the rolls made there.
  await stats.getByRole("button", { name: "+4", exact: true }).click();
  await expect(stats.getByText("75%", { exact: true })).toHaveCount(0);
  await expect(stats.getByText("100%", { exact: true })).toBeVisible();
  await stats.getByRole("button", { name: "+8", exact: true }).click();
  // An empty level keeps the table's shape: dashes, no message.
  await expect(stats.getByText("100%", { exact: true })).toHaveCount(0);
  await expect(stats.getByText("SPD", { exact: true })).toBeVisible();
  await expect(stats.getByText("—").first()).toBeVisible();

  // One shape for every level toggle and filter: the dialog never changes height.
  const height = async () => (await stats.boundingBox())!.height;
  await stats.getByRole("button", { name: "Every level" }).click();
  const all = await height();
  for (const name of ["+4", "+16", "+8"]) {
    await stats.getByRole("button", { name, exact: true }).click();
    expect(await height()).toBe(all);
  }
  await stats.getByRole("button", { name: "Every level" }).click();
  await stats.getByRole("button", { name: "Filter", exact: true }).click();
  // Only two slots have rolls; keep the last one.
  await page
    .getByText("Slot", { exact: true })
    .locator("../..")
    .locator("button:not([disabled])")
    .last()
    .click();
  await page.keyboard.press("Escape");
  expect(await height()).toBe(all);
});

/** The cost chart is the point of the record: it answers "what will +12 cost
 *  me", and it fills in over time from per-LEVEL observations. */
test("the record shows what each level has cost on average", async ({ page }) => {
  const dump = vaultWithALowPiece();
  dump.gearStats = {
    silverSpent: 300000,
    upgrades: 3,
    failures: 0,
    rolls: {},
    // level|chance -> total silver and how many times it was reached.
    levels: {
      "15|2": { silver: 1834000, count: 2 },
      "8": { silver: 18200, count: 7 },
    },
    updatedMs: 1_700_000_000_000,
  };
  await openGear(page, dump);
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Gear statistics…" }).click();
  const stats = page.getByRole("dialog").filter({ hasText: "Gear statistics" }).first();

  // A bar per level reached, its average on top and in its hover.
  await expect(stats.getByText("2600", { exact: true })).toBeVisible();
  await expect(stats.getByText("917.0k", { exact: true })).toBeVisible();
  await stats.getByText("+8", { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Average: 2,600 silver");
  await expect(page.getByRole("tooltip")).toContainText("Reached: 7");
  // No price to +8 while +1 to +7 were never reached: a sum with gaps
  // would read too low.
  await stats.getByText("From +0 to +8").hover();
  await expect(
    page
      .getByRole("tooltip")
      .filter({ hasText: "Not every level on the way has been reached yet." }),
  ).toBeVisible();
  // No rolls: one line, and no filters with nothing behind them.
  await expect(stats.getByText(/^No rolls recorded yet\./)).toBeVisible();
  await expect(stats.getByRole("button", { name: "Every level" })).toHaveCount(0);
});

/** The record keeps which kind of piece each level came from, and the
 *  Gear page's own filter narrows the charts to it: a level's price depends
 *  on the piece's rank and rarity. */
test("the gear statistics filter by the kind of piece", async ({ page }) => {
  const dump = vaultWithALowPiece();
  dump.gearStats = {
    silverSpent: 1500,
    upgrades: 3,
    failures: 1,
    rolls: {},
    // level|chance|slot|rank|rarity|set: +12 on a 6★ and on a 5★ boot,
    // and an older +12 that never said which piece it was.
    levels: {
      "12||6|6|5|3": { silver: 900, count: 1 },
      "12||6|5|4|3": { silver: 300, count: 1 },
      "12": { silver: 300, count: 1 },
    },
    updatedMs: 1_700_000_000_000,
  };
  await openGear(page, dump);
  await page.getByRole("button", { name: "Gear statistics…" }).click();
  const stats = page.getByRole("dialog").filter({ hasText: "Gear statistics" }).first();

  // Every record: three levels at 500 on average, one upgrade gained nothing.
  const perLevel = stats.getByText("Silver per level, on average").locator("..");
  await expect(perLevel).toContainText("500");
  await expect(stats.getByText("Upgrades that gained nothing")).toBeVisible();
  await stats.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "6★", exact: true }).click();
  await page.keyboard.press("Escape");
  // 6★ alone: its one level, and nothing a failure (which has no piece) says.
  await expect(perLevel).toContainText("900");
  await expect(stats.getByText("Upgrades that gained nothing")).toHaveCount(0);
});

test("Upgrade runs the plan, and reports what it spent", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  const start = run.getByRole("button", { name: "Upgrade", exact: true });
  await expect(start).toBeEnabled();
  await start.click();

  // The mock answers one level, 1,200 silver — the run states the spend and
  // the levels gained, because nothing could have predicted either.
  await expect(run.getByText(/1,200 silver spent/)).toBeVisible();
  // …and the record is written ONCE, at the end.
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_gear_stats");
  expect(writes).toHaveLength(1);
});

/** The backend reads each piece's level back off the game after its command,
 *  so the panel knows where a piece landed long before the store does. It used
 *  to replan from the vault copy it opened with, leaving every card saying
 *  "4 → 12" after the game had already done it. */
test("a piece the run has levelled says so, without waiting for a sync", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  await expect(run.getByText("4 → 12")).toBeVisible();

  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText(/1,200 silver spent/)).toBeVisible();

  // The mock took 9001 to the target: its card joins the other one. The
  // fixture is OFFLINE, so no store sync can be what carried this — the
  // panel is showing what the run itself measured.
  await expect(run.getByText("4 → 12")).toHaveCount(0);
  await expect(run.getByText("0 in run · 2 already there · 0 kept back")).toBeVisible();
});

/** A card is not redrawn by its level: the primary stat and every substat
 *  scale with it, so a refresh that moved only the level showed the new level
 *  beside the old numbers. The run re-reads the WHOLE
 *  row and decodes it with the sync's own decoder. */
test("an upgraded piece shows its new stats, not just its new level", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  // Both fixture pieces render the store's primary as 0; only 9001 is run.
  await expect(run.getByText("+4")).toBeVisible();
  await expect(run.getByText("HP 0")).toHaveCount(2);

  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText(/1,200 silver spent/)).toBeVisible();

  // The refreshed ROW carries both: level 12 AND the primary that goes with
  // it (the mock puts 10 HP per level on it). The level moving while the stat
  // stayed at 0 is exactly the bug.
  await expect(run.getByText("+12")).toBeVisible();
  await expect(run.getByText("HP 120")).toBeVisible();
  // The piece the run never touched keeps the store's copy.
  await expect(run.getByText("HP 0")).toHaveCount(1);
});

/** A run that stops short has still moved its pieces, and the cards must show
 *  where they actually got to rather than where they started. */
test("a stalled run still shows the levels it did gain", async ({ page }) => {
  await openGear(page, vaultWithALowPiece(), {
    upgrade_piece: {
      artifactId: 9001,
      levelBefore: 4,
      levelAfter: 6,
      silver: 2600,
      chance: null,
      upgraded: true,
    },
    // The game agrees: the piece really is at 6, not at the target.
    artifact_rows: artifactRowsAt(6),
  });
  const run = await openRun(page);
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText(/Do you have silver left\?/)).toBeVisible();
  // Short of the target, so still in the run — but from 6, not from 4.
  await expect(run.getByText("6 → 12")).toBeVisible();
  await expect(run.getByText("4 → 12")).toHaveCount(0);
});

/** A level that does not land is the run hitting a wall — out of silver, most
 *  likely — and it must say so rather than looking finished. */
test("a level that does not go through stops the run and says why", async ({ page }) => {
  await openGear(page, vaultWithALowPiece(), {
    upgrade_piece: {
      artifactId: 9001,
      levelBefore: 4,
      levelAfter: 6,
      silver: 2600,
      chance: null,
      // Short of the target (12): the game stopped early, out of silver.
      upgraded: true,
    },
  });
  const run = await openRun(page);
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText(/Do you have silver left\?/)).toBeVisible();
});

test("an event's points stop the run, a step at a time", async ({ page }) => {
  const e = gameSurface.leveling.events;
  const event = (points: number) => [
    {
      id: 9,
      title: "Made-up Upgrades",
      state: e.runningState,
      startsAt: null,
      endsAt: null,
      points,
      milestones: [
        { id: 501, points: 50, rewards: [] },
        { id: 502, points: 500, rewards: [] },
      ],
      rules: [8, 12].map((level) => ({
        action: e.gearUpgradeAction,
        points: 60,
        conditions: { [e.gearRuleField]: { [e.gearLevelField]: level } },
      })),
      farmable: true,
    },
  ];
  await openGear(page, vaultWithALowPiece(), {
    events_now: afterCommand("upgrade_piece", event(0), event(60)),
    upgrade_piece: {
      artifactId: 9001,
      levelBefore: 4,
      levelAfter: 8,
      silver: 700,
      chance: null,
      upgraded: true,
    },
    artifact_rows: artifactRowsAt(8),
    // The goal picked on the Farm page is where the dialog stops.
    store_load_family: byArg("family", {
      farms: { farm: null, run: { eventGoals: [{ eventId: 9, points: 50 }] } },
    }),
  });
  const run = await openRun(page);
  await expect(run.getByTestId("upgrade-stops")).toContainText("50 points");
  await run.getByRole("button", { name: "Upgrade", exact: true }).click();
  await expect(run.getByText("Stopped: Made-up Upgrades reached 50 points.")).toBeVisible();
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "upgrade_piece");
  expect(asks.map((c) => c.args.target)).toEqual([8]);
});

test("a picked milestone shows what it pays, the field closed too", async ({ page }) => {
  const e = gameSurface.leveling.events;
  await openGear(page, vaultWithALowPiece(), {
    events_now: [
      {
        id: 9,
        title: "Made-up Upgrades",
        state: e.runningState,
        startsAt: null,
        endsAt: null,
        points: 0,
        milestones: [{ id: 502, points: 500, rewards: [{ kind: "resource", id: 2, count: 1000 }] }],
        rules: [
          {
            action: e.gearUpgradeAction,
            points: 60,
            conditions: { [e.gearRuleField]: { [e.gearLevelField]: 8 } },
          },
        ],
        farmable: true,
      },
    ],
    store_load_family: byArg("family", {
      farms: { farm: null, run: { eventGoals: [{ eventId: 9, points: 500 }] } },
    }),
  });
  const run = await openRun(page);
  const field = run.getByTestId("upgrade-stops").getByRole("combobox");
  await expect(field).toContainText("500 points");
  await expect(field).toContainText("1,000");
});

// Sell and upgrade follows them the same way.
for (const button of ["Upgrade", "Sell and upgrade"]) {
  test(`the event's points move while the run goes, with no goal set (${button})`, async ({
    page,
  }) => {
    const e = gameSurface.leveling.events;
    const event = (points: number) => [
      {
        id: 9,
        title: "Made-up Upgrades",
        state: e.runningState,
        startsAt: null,
        endsAt: null,
        points,
        milestones: [{ id: 501, points: 500, rewards: [] }],
        rules: [
          {
            action: e.gearUpgradeAction,
            points: 60,
            conditions: { [e.gearRuleField]: { [e.gearLevelField]: 8 } },
          },
        ],
        farmable: true,
      },
    ];
    await openGear(page, vaultWithALowPiece(), {
      events_now: afterCommand("upgrade_piece", event(0), event(60)),
      upgrade_piece: {
        artifactId: 9001,
        levelBefore: 4,
        levelAfter: 8,
        silver: 700,
        chance: null,
        upgraded: true,
      },
      artifact_rows: artifactRowsAt(8),
      sfc_verdicts: {
        fileName: "made-up.sfc",
        ruleCount: 1,
        receivedMs: 1,
        items: [9001, 9002].map((id) => ({ id, keep: true, matched: [] })),
      },
    });
    const run = await openRun(page);
    await expect(run.getByTestId("upgrade-stops")).toContainText("0 points right now");
    if (button !== "Upgrade") await runMode(run, "Sell and upgrade").click();
    await runButton(run, button).click();
    if (button !== "Upgrade") {
      await confirmDialog(page).getByRole("button", { name: button, exact: true }).click();
    }
    await expect(run.getByTestId("upgrade-stops")).toContainText("60 points right now");
  });
}

/** Sell and upgrade: the farm's gear pass over the
 *  selection. Three +4 pieces to 12: the sellfile keeps 9001, sells 9002, and
 *  sells 9003, which an in-game lock keeps. */
test("Sell and upgrade asks once, sells at the checks and reports what it sold", async ({
  page,
}) => {
  const vault = vaultWithALowPiece();
  const { artifacts } = vault.artifacts as { artifacts: Record<string, unknown>[] };
  artifacts[1]!.level = 4;
  artifacts.push({ ...artifacts[0], id: 9003, kindId: 3, level: 4, readOnly: true });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      store_get: vault,
      sfc_verdicts: {
        fileName: "made-up.sfc",
        ruleCount: 1,
        receivedMs: 1,
        items: [9001, 9002, 9003].map((id) => ({ id, keep: id === 9001, matched: [] })),
      },
      resource_snapshot: afterCommand("execute_sell", { Silver: 5_000_000 }, { Silver: 5_012_000 }),
    },
  });
  await page.goto("/");
  await openPage(page, "Gear");
  await expect(page.getByText(/^3 pieces/)).toBeVisible();
  const run = await openRun(page);
  await expect(run.getByText("3 in run · 0 already there · 0 kept back")).toBeVisible();
  await expect(run.getByRole("button", { name: "Upgrade", exact: true })).toBeVisible();

  // Selling is a value of the run: the cards and the count say what it does
  // to each piece before a coin is spent.
  await runMode(run, "Sell and upgrade").click();
  await expect(
    run.getByText("1 in run · 1 sold first · 0 already there · 1 kept back"),
  ).toBeVisible();
  await expect(run.getByText("Sold first", { exact: true })).toHaveCount(1);
  await expect(run.getByText("Kept back", { exact: true })).toHaveCount(1);
  await expect(run.getByText("4 → 12", { exact: true })).toHaveCount(1);

  await runButton(run, "Sell and upgrade").click();
  // Answered by its own verb: the panel behind it has a Cancel too.
  const ask = confirmDialog(page);
  await expect(ask).toContainText("A sale cannot be undone.");
  await ask.getByRole("button", { name: "Sell and upgrade", exact: true }).click();
  await expect(page.getByText("A sale cannot be undone.")).toHaveCount(0);

  // Then no question more: the run ends with what it sold and kept back.
  await expect(
    run.getByText(/^1 piece sold for 12\D?000 silver\. 1 piece kept back\.$/),
  ).toBeVisible();
  // The bar counts the last round: only the piece that was left for it.
  await expect(run.getByText(/^To \+\d+: 1 of 1 done$/)).toBeVisible();
  await expect(run.getByText(/· 1 piece sold$/)).toBeVisible();
  const log = await readInvokeLog(page);
  // The kept piece goes to the first check, the next one being the level.
  expect(log.filter((c) => c.command === "upgrade_piece").map((c) => c.args)).toEqual([
    { account: "test-social-1", artifactId: 9001, target: 8, inbox: false },
  ]);
  expect(log.filter((c) => c.command === "execute_sell").map((c) => c.args.ids)).toEqual([[9002]]);
  // Stop turns back into the button, dimmed: what is left is the locked
  // piece alone, which a second run would neither upgrade nor sell.
  await expect(runButton(run, "Sell and upgrade")).toBeDisabled();
});

/** Back to Upgrade only: the same run upgrades everything again and sells nothing. */
test("Upgrade only plans every piece up to the level again", async ({ page }) => {
  await openGear(page, vaultWithALowPiece(), {
    sfc_verdicts: {
      fileName: "made-up.sfc",
      ruleCount: 1,
      receivedMs: 1,
      items: [9001, 9002].map((id) => ({ id, keep: false, matched: [] })),
    },
  });
  const run = await openRun(page);
  await runMode(run, "Sell and upgrade").click();
  await expect(run.getByText("Sold first", { exact: true })).toHaveCount(1);
  await runMode(run, "Upgrade only").click();
  await expect(run.getByText("Sold first", { exact: true })).toHaveCount(0);
  await expect(run.getByRole("button", { name: "Upgrade", exact: true })).toBeEnabled();
});

test("without a sellfile Sell and upgrade is dimmed and says why", async ({ page }) => {
  await openGear(page, vaultWithALowPiece());
  const run = await openRun(page);
  const sell = runMode(run, "Sell and upgrade");
  await expect(sell).toBeDisabled();
  await sell.locator("..").hover();
  await expect(
    page.getByRole("tooltip", {
      name: "SellfileCreator has sent no sellfile for this account.",
      exact: true,
    }),
  ).toBeVisible();
  // Upgrade still runs a plain upgrade.
  await expect(run.getByRole("button", { name: "Upgrade", exact: true })).toBeEnabled();
});
