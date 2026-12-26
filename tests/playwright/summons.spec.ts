/**
 * The Shard Tracker page on the mocked backend: one card per shard kind the game's
 * rules list, each count with what it means for the next summons, and the
 * count that is its own field. The document is the mock's
 * `SUMMONS_DOC`: the game's own rules, made-up counts.
 */
import { expect, test, type Page } from "./fixtures";
import gameSurface from "../../src/gameSurface";
import { openPage } from "./nav";
import { fails, mockTauri, readInvokeLog, type Responder } from "./tauri-mock";

async function boot(page: Page, overrides?: Record<string, Responder>) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await openPage(page, "Shard Tracker");
}

test("each shard kind shows its counts and what they mean", async ({ page }) => {
  await boot(page);
  const ancient = page.getByTestId("summons-card-Ancient");
  await expect(ancient).toBeVisible();
  await expect(page.getByTestId("summons-card-Legendary")).toBeVisible();
  await expect(page.getByTestId("summons-card-Mystery")).toBeVisible();

  // 205 Ancient summons without a Legendary: Mercy adds 6 steps of 5%.
  const legendary = ancient.getByTestId("summons-line-Legendary");
  await expect(legendary.getByTestId("summons-count")).toHaveText("205");
  await expect(legendary).toContainText("30.5%");
  await expect(legendary.getByTestId("summons-mercy-on")).toHaveText("15");
  // 4 without an Epic: Mercy starts at 20.
  await expect(
    ancient.getByTestId("summons-line-Epic").getByTestId("summons-mercy-wait"),
  ).toHaveText("16");
  // Mystery has no Mercy: its top rarity, at the game's chance.
  const rare = page.getByTestId("summons-card-Mystery").getByTestId("summons-line-Rare");
  await expect(rare).toContainText("1.4%");
  await expect(rare.getByTestId("summons-no-mercy")).toBeVisible();
});

test("All: what summoning everything held gives, and the next ten alike", async ({ page }) => {
  await boot(page);
  // The board holds 3 Ancient shards: 205 without a Legendary, the next
  // three at 30.5%, 35.5% and 40.5% — 73.3% for at least one.
  const ancient = page.getByTestId("summons-card-Ancient");
  await expect(ancient.getByText("All 3", { exact: true })).toBeVisible();
  const legendary = ancient.getByTestId("summons-line-Legendary");
  await expect(legendary.getByTestId("summons-all")).toHaveText("73.3%");
  // Within the next ten Mercy makes one all but sure: the cell says how many.
  await expect(legendary.getByTestId("summons-next-many")).toHaveText("1");
  await legendary.getByTestId("summons-next-many").hover();
  await expect(page.getByRole("tooltip")).toContainText("If you summon 10 more: 1 Legendary");
  // Prism Crystals: 30 held at 10 a summon. Cursed Remnants: none held, so
  // the head is just "All" and the cells are empty.
  await expect(
    page.getByTestId("summons-card-HeroSummonToken").getByText("All 3", { exact: true }),
  ).toBeVisible();
  const remnant = page.getByTestId("summons-card-ParticleSummon");
  await expect(remnant.getByText("All", { exact: true })).toBeVisible();
  await expect(remnant.getByTestId("summons-all").first()).toHaveText("–");
});

test("the cards stand in the tracker's order, Void before Sacred", async ({ page }) => {
  await boot(page);
  // The mock lists the kinds in another order; the page sorts them.
  const cards = page.locator('[data-testid^="summons-card-"]');
  await expect(cards).toHaveCount(7);
  expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).toEqual([
    "summons-card-Mystery",
    "summons-card-Ancient",
    "summons-card-Void",
    "summons-card-Legendary",
    "summons-card-Mythical",
    "summons-card-HeroSummonToken",
    "summons-card-ParticleSummon",
  ]);
});

test("the last summons read in the game's order, the newest at the right", async ({ page }) => {
  await boot(page);
  // The backend keeps the history newest first: Kael, then an older one.
  const faces = page
    .getByTestId("summons-card-Ancient")
    .getByTestId("summons-recent")
    .locator("[data-portrait] img");
  await expect(faces).toHaveCount(2);
  await expect(faces.last()).toHaveAttribute("alt", "Kael");
  await expect(faces.first()).not.toHaveAttribute("alt", "Kael");
});

test("the last summons fit the card, and faces landing change no height", async ({ page }) => {
  await boot(page);
  const card = (kind: string) => page.getByTestId(`summons-card-${kind}`);
  // Ten of the twelve Mystery faces, overlapped inside the card.
  const recent = card("Mystery").getByTestId("summons-recent");
  await expect(recent.locator("[data-portrait] img")).toHaveCount(10);
  const edge = await card("Mystery").evaluate((e) => e.getBoundingClientRect().right);
  const rights = await recent
    .locator("[data-portrait]")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
  // Half a pixel for sub-pixel layout: the last face sits flush at the edge.
  for (const right of rights) expect(right).toBeLessThanOrEqual(edge + 0.5);
  // A card with no summons yet keeps the strip's height.
  const full = await card("Mystery").getByTestId("summons-recent").boundingBox();
  const empty = await card("Legendary").getByTestId("summons-recent").boundingBox();
  expect(empty!.height).toBe(full!.height);
});

test("Last: each rarity's newest champion and the summons it took", async ({ page }) => {
  await boot(page);
  const ancient = page.getByTestId("summons-card-Ancient");
  const epic = ancient.getByTestId("summons-line-Epic").getByTestId("summons-last");
  await expect(epic).toHaveText("17");
  await expect(epic.locator("[data-portrait] img")).toHaveCount(1);
  // No Legendary seen: the cell keeps its room, empty.
  const legendary = ancient.getByTestId("summons-line-Legendary").getByTestId("summons-last");
  await expect(legendary.locator("[data-portrait] img")).toHaveCount(0);
  const [a, b] = await Promise.all([epic.boundingBox(), legendary.boundingBox()]);
  expect(b!.height).toBe(a!.height);
});

test("a count is its own field, and correcting it moves nothing", async ({ page }) => {
  await boot(page);
  const line = page.getByTestId("summons-card-Ancient").getByTestId("summons-line-Legendary");
  const count = line.getByRole("button", { name: "Set the Legendary count" });
  const table = page.getByTestId("summons-card-Ancient").getByTestId("summons-line-Epic");
  const before = await count.boundingBox();
  const below = await table.getByTestId("summons-count").boundingBox();
  await count.click();
  const field = line.getByRole("spinbutton");
  await expect(field).toBeFocused();
  // The Epic row under it holds still while the field is open.
  expect(await table.getByTestId("summons-count").boundingBox()).toEqual(below);
  // Escape keeps the count.
  await field.fill("7");
  await field.press("Escape");
  await expect(line.getByTestId("summons-count")).toHaveText("205");
  // Enter saves the one count typed.
  await count.click();
  await line.getByRole("spinbutton").fill("10");
  await line.getByRole("spinbutton").press("Enter");
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "summons_set_count")
        .map((c) => `${c.args.kind}:${c.args.rarity}:${c.args.count}`),
    )
    .toEqual(["Ancient:Legendary:10"]);
  await expect(count).toBeVisible();
  expect((await count.boundingBox())!.y).toBe(before!.y);
});

test("a refused correction says why and keeps the stored count", async ({ page }) => {
  await boot(page, { summons_set_count: fails("the store is not open") });
  const line = page.getByTestId("summons-card-Ancient").getByTestId("summons-line-Legendary");
  await line.getByRole("button", { name: "Set the Legendary count" }).click();
  await line.getByRole("spinbutton").fill("10");
  await line.getByRole("spinbutton").press("Enter");
  await expect(page.getByText("The count did not change: the store is not open")).toBeVisible();
  await expect(line.getByTestId("summons-count")).toHaveText("205");
});

test("your own rate shows from the first summon, and the total sits at the top", async ({
  page,
}) => {
  await boot(page);
  const ancient = page.getByTestId("summons-card-Ancient");
  // 3 Epics in 60 summons the app saw.
  await expect(ancient.getByTestId("summons-line-Epic").getByTestId("summons-rate")).toHaveText(
    "5%",
  );
  await expect(page.getByTestId("summons-seen-Ancient")).toHaveText("60");
  // Prism: one summon seen, no Legendary in it.
  const prism = page.getByTestId("summons-card-HeroSummonToken");
  await expect(prism.getByTestId("summons-line-Legendary").getByTestId("summons-rate")).toHaveText(
    "0%",
  );
  // Cursed Remnants: none seen, so no rate, and the hover says why.
  const none = page
    .getByTestId("summons-card-ParticleSummon")
    .getByTestId("summons-line-Mythical")
    .getByTestId("summons-rate");
  await expect(none).toHaveText("–");
  await none.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "No summons seen yet." })).toBeVisible();
});

test("Prism Crystals and Cursed Remnants: their odds, and who keeps the count", async ({
  page,
}) => {
  await boot(page);
  // 30 Prism summons without a Legendary: Mercy adds 11 steps of 4%.
  const prism = page.getByTestId("summons-card-HeroSummonToken");
  const legendary = prism.getByTestId("summons-line-Legendary");
  await expect(legendary.getByTestId("summons-count")).toHaveText("30");
  await expect(legendary).toContainText("50%");
  // 50 Remnant summons without a Mythical: 27 steps of 1%.
  const remnant = page.getByTestId("summons-card-ParticleSummon");
  await expect(remnant.getByTestId("summons-line-Mythical")).toContainText("29.5%");
  // The game keeps Cursed Remnants' count: nothing to set by hand. The app
  // counts Prism Crystals, which can be set like a shard.
  await expect(remnant.getByTestId("summons-game-counts")).toBeVisible();
  await expect(remnant.getByRole("button", { name: "Set the Mythical count" })).toHaveCount(0);
  await expect(prism.getByRole("button", { name: "Set the Legendary count" })).toBeVisible();
  await expect(prism.getByTestId("summons-game-counts")).toHaveCount(0);
});

test("a full HD window shows every card with no scrollbar", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mockTauri(page);
  await page.goto("/");
  await openPage(page, "Shard Tracker");
  await expect(page.locator('[data-testid^="summons-card-"]')).toHaveCount(7);
  // Nothing on the page scrolls: the cards share the window's height. Each
  // box that does is named by its nearest test id, with its two heights.
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("*")]
          .filter(
            (e) =>
              e.scrollHeight > e.clientHeight + 1 &&
              /auto|scroll/.test(getComputedStyle(e).overflowY),
          )
          .map(
            (e) =>
              `${e.closest("[data-testid]")?.getAttribute("data-testid") ?? e.tagName} ${e.scrollHeight}/${e.clientHeight}`,
          ),
      ),
    )
    .toEqual([]);
});

/** A made-up running event that pays points for `action`. */
const summonEvent = (id: number, title: string, action: string, points: number) => {
  const e = gameSurface.leveling.events;
  return {
    id,
    title,
    state: e.runningState,
    startsAt: null,
    endsAt: null,
    points,
    milestones: [
      { id: 1, points: 100, rewards: [] },
      { id: 2, points: 1_000, rewards: [] },
    ],
    rules: [{ action, points: 10, conditions: {} }],
    farmable: false,
  };
};

test("a summoning event shows its points and next milestone at the top", async ({ page }) => {
  const e = gameSurface.leveling.events;
  await boot(page, {
    events_now: [summonEvent(1, "Made-up Summon Rush", e.shardsOpenAction, 240)],
  });
  const band = page.getByTestId("summons-events");
  await expect(band).toContainText("Made-up Summon Rush");
  await expect(band.getByTestId("summons-event-points")).toHaveText("240 points");
  await expect(band).toContainText("Next milestone at 1,000");
});

test("a Champion Chase (summoned or received) shows its points; other events stay off", async ({
  page,
}) => {
  const e = gameSurface.leveling.events;
  await boot(page, {
    events_now: [
      summonEvent(2, "Made-up Chase", e.heroSummonAction, 1_200),
      summonEvent(3, "Made-up Training", e.levelUpAction, 50),
      summonEvent(4, "Made-up Receive", e.heroReceiveAction, 30),
    ],
  });
  const band = page.getByTestId("summons-events");
  await expect(band.getByTestId("summons-event")).toHaveCount(2);
  await expect(band).toContainText("Made-up Chase");
  await expect(band).toContainText("Made-up Receive");
  await expect(band).not.toContainText("Made-up Training");
  await expect(band.getByTestId("summons-event-points").first()).toHaveText("1,200 points");
  await expect(band).toContainText("Every milestone reached");
});

test("no summoning event or tournament: no points card", async ({ page }) => {
  await boot(page);
  await expect(page.getByTestId("summons-card-Ancient")).toBeVisible();
  await expect(page.getByTestId("summons-events")).toHaveCount(0);
});
