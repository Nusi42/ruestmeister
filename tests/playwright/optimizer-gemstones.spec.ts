/**
 * Gemstones in the Optimizer's Scenario tab: the Relic card lists the
 * gemstones in the relic the champion wears, slot by slot, and their effect
 * rows. The slots follow the game until one is changed; a change is a pick
 * the run scores (`settings.stonePicks`), a theorycraft while it differs
 * from the worn gemstones, and ⟲ follows the game again. A Live Arena
 * gemstone read for another place says so and scores nothing (the row comes
 * from the backend).
 */
import type { ChampionEffectRow } from "../../src/api";
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { afterCommand, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** Kael's worn Unholy Grail with two Pierce Defenses and, in its circle,
 *  `circle` (a gemstone kind id; undefined = empty). Each circle carries
 *  its own family tag, so a reload after a sync decodes the roster again.
 *  `settings`: Kael's stored Optimizer settings. */
function storeWithGemstones(circle?: number, settings?: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as {
    champions: { champions: { id: number; relic?: Record<string, unknown> }[] };
    familyMs?: Record<string, number>;
    settings?: Record<string, unknown>;
  };
  if (settings) dump.settings = { ...dump.settings, 60: settings };
  const tag = (circle ?? 0) + 1;
  dump.familyMs = { ...dump.familyMs, artifacts: tag, champions: tag, bonuses: tag };
  const kael = dump.champions.champions.find((c) => c.id === 60)!;
  kael.relic = {
    ...kael.relic,
    stones: [
      { shape: "Triangle", typeId: 3 },
      { shape: "Triangle", typeId: 3 },
      { shape: "Circle", typeId: circle },
    ],
  };
  return dump;
}

/** Circle gemstone kind ids (corpus `stones`). */
const BOSS_SLAYER = 80;
const FOEKILLER = 37;
const UNERRING_FOCUS = 19;

const row = (
  r: Pick<ChampionEffectRow, "skillId" | "name"> & Partial<ChampionEffectRow>,
): ChampionEffectRow => ({
  description: null,
  ig: 0,
  dmul: 0,
  rider: 0,
  taken: 0,
  active: true,
  unresolved: [],
  chance: null,
  modeled: true,
  ...r,
});

const ROWS: ChampionEffectRow[] = [
  // Two Pierce Defenses read as one row, its copies folded in.
  row({ skillId: 4000002, name: "Stone Skill Rare 4000002", ig: 0.06, active: false }),
  // A Live Arena gemstone in another place.
  row({ skillId: 4000090, name: "Stone Skill 4000090", modeled: false, liveArenaOnly: true }),
];

function relicCard(page: Page) {
  return page
    .locator("div")
    .filter({ has: page.getByRole("button", { name: /^Restore equipped relic$/ }) })
    .filter({ has: page.getByText("Relic", { exact: true }) })
    .last();
}

/** `store`: what the store reads back; `syncMoves`: a sync says the store
 *  moved, so the Optimizer reads it again (the in-game change). */
async function openScenario(page: Page, store: unknown = storeWithGemstones(), syncMoves = false) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: store,
      ...(syncMoves && {
        store_sync: { ...(DEFAULT_RESPONSES.store_sync as object), changed: true },
      }),
      optimizer_effect_rows: ROWS,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await layoutSettled(page);
}

/** The stone picks the last effect-rows read was sent. */
async function lastPicks(page: Page) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_effect_rows");
  const settings = calls.at(-1)?.args.settings as { stonePicks?: unknown } | undefined;
  return settings?.stonePicks ?? null;
}

test("the relic card lists the worn gemstones and their rows", async ({ page }) => {
  await openScenario(page);
  const card = relicCard(page);
  await expect(card.getByText("Gemstones", { exact: true })).toBeVisible();
  const slots = card.getByRole("group", { name: "Gemstones" });
  await expect(slots.getByText("Pierce Defenses", { exact: true })).toHaveCount(2);
  await expect(slots.getByText("No gemstone", { exact: true })).toHaveCount(1);
  // The row is named after the gemstone, never the game's placeholder.
  await expect(card.getByText("Stone Skill Rare 4000002")).toHaveCount(0);
  await expect(card).toContainText("Counts only in Live Arena.");
  // Gemstone rows belong to the relic, not to the blessing.
  const blessing = page
    .locator("div")
    .filter({ has: page.getByRole("button", { name: /^Restore equipped blessing$/ }) })
    .last();
  await expect(blessing).not.toContainText("Pierce Defenses");
  // The game's gemstones are the default: no switch, nothing to restore,
  // nothing is a theorycraft.
  expect(await lastPicks(page)).toBeNull();
  await expect(card.getByRole("button", { name: "Theorycraft", exact: true })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Restore equipped gemstones" })).toBeDisabled();
  await expect(card.getByRole("img", { name: "Theorycraft" })).toHaveCount(0);
});

/** The circle slot's pick: opens it and takes `name`. */
async function pickCircle(page: Page, from: string, name: string) {
  // A slot's chip is named by its art and its label: "Boss Slayer Boss Slayer".
  await relicCard(page)
    .getByRole("button", { name: new RegExp(`^${from}`) })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
}

test("a changed slot is a theorycraft until restored", async ({ page }) => {
  await openScenario(page);
  const card = relicCard(page);
  const mark = card.getByRole("img", { name: "Theorycraft" });
  const restore = card.getByRole("button", { name: "Restore equipped gemstones" });
  // The empty circle slot: its pick list holds circle gemstones only.
  await card.getByRole("button", { name: "No gemstone", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Boss Slayer" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Pierce Defenses" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Boss Slayer" }).click();
  await expect.poll(() => lastPicks(page)).toEqual([null, null, BOSS_SLAYER]);
  await expect(mark).toHaveCount(1);
  // ✕ empties a slot that held one.
  await card
    .getByRole("button", { name: /Pierce Defenses/ })
    .first()
    .hover();
  await card.getByRole("button", { name: "Remove Pierce Defenses" }).first().click();
  await expect.poll(() => lastPicks(page)).toEqual([0, null, BOSS_SLAYER]);
  // ⟲: every slot as the game holds it, followed again.
  await restore.click();
  await expect.poll(() => lastPicks(page)).toBeNull();
  await expect(mark).toHaveCount(0);
  await expect(restore).toBeDisabled();
  // Picking back what the slot holds is the way back too.
  await pickCircle(page, "No gemstone", "Boss Slayer");
  await expect.poll(() => lastPicks(page)).toEqual([null, null, BOSS_SLAYER]);
  await pickCircle(page, "Boss Slayer", "Score with no gemstone");
  await expect.poll(() => lastPicks(page)).toBeNull();
});

test("an in-game change shows after a sync until a slot is changed here", async ({ page }) => {
  // The game's circle: empty at first, Boss Slayer after the first sync the
  // user presses (the app syncs once at start), Foekiller after the next.
  // By then the store holds the pick made below, as the real one does once
  // the app saved it.
  await openScenario(
    page,
    afterCommand(
      "store_sync",
      storeWithGemstones(),
      afterCommand(
        "store_sync",
        storeWithGemstones(BOSS_SLAYER),
        storeWithGemstones(FOEKILLER, { stonePicks: [null, null, UNERRING_FOCUS] }),
        3,
      ),
      2,
    ),
    true,
  );
  const card = relicCard(page);
  const slots = card.getByRole("group", { name: "Gemstones" });
  await expect(slots.getByText("No gemstone", { exact: true })).toHaveCount(1);
  // Following the game: the sync brings the new gemstone in, no theorycraft.
  await page.getByTestId("sync-chip").click();
  await expect(slots.getByText("Boss Slayer", { exact: true })).toBeVisible();
  await expect(card.getByRole("img", { name: "Theorycraft" })).toHaveCount(0);
  expect(await lastPicks(page)).toBeNull();
  // A pick here stays: the next in-game change does not replace it.
  await pickCircle(page, "Boss Slayer", "Unerring Focus");
  await expect.poll(() => lastPicks(page)).toEqual([null, null, UNERRING_FOCUS]);
  await expect(card.getByRole("img", { name: "Theorycraft" })).toHaveCount(1);
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "store_save_settings" &&
          JSON.stringify((c.args.settings as { stonePicks?: unknown }).stonePicks) ===
            JSON.stringify([null, null, UNERRING_FOCUS]),
      ),
    )
    .toBe(true);
  await page.getByTestId("sync-chip").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "store_sync").length)
    .toBeGreaterThanOrEqual(3);
  await expect(slots.getByText("Unerring Focus", { exact: true })).toBeVisible();
  await expect(slots.getByText("Foekiller", { exact: true })).toHaveCount(0);
  await expect(card.getByRole("img", { name: "Theorycraft" })).toHaveCount(1);
});

test("Theorycraft stored with every slot kept follows the game", async ({ page }) => {
  // The shape the retired Score "Theorycraft" stored before any slot changed.
  await openScenario(page, storeWithGemstones(undefined, { stonePicks: [null, null, null] }));
  const card = relicCard(page);
  await expect(card.getByRole("button", { name: "Restore equipped gemstones" })).toBeDisabled();
  await expect(card.getByRole("img", { name: "Theorycraft" })).toHaveCount(0);
  expect(await lastPicks(page)).toBeNull();
});

/** Kael's store with another champion wearing a Mask of Rage (relic kind 2):
 *  its read slots are a Square and a Circle. `kaelStones` replaces Kael's
 *  own slot read (undefined = a roster read before the slots were). */
function storeWithMaskOfRage(kaelStones?: unknown[]) {
  const dump = storeWithGemstones() as {
    champions: { champions: { id: number; relic?: Record<string, unknown> }[] };
  };
  const list = dump.champions.champions;
  const kael = list.find((c) => c.id === 60)!;
  kael.relic = { ...kael.relic, stones: kaelStones };
  list.push({
    ...structuredClone(kael),
    id: 61,
    relic: {
      id: 9001,
      typeId: 2,
      level: 3,
      rank: kael.relic.rank,
      stones: [{ shape: "Square", typeId: 12 }, { shape: "Circle" }],
    },
  });
  return dump;
}

async function openWith(page: Page, store: unknown, rows: ChampionEffectRow[]) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: store, optimizer_effect_rows: rows } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await layoutSettled(page);
}

test("a picked relic she does not wear has its kind's slots, empty, as picks", async ({ page }) => {
  await openWith(page, storeWithMaskOfRage(), []);
  const card = relicCard(page);
  await card.getByRole("button", { name: "Edit…" }).last().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Mask of Rage/ })
    .click();
  // Its slots are its kind's (the corpus: one circle), held empty: the
  // gemstone in the wearer's slot is hers, not this relic's.
  const slots = card.getByRole("group", { name: "Gemstones" });
  await expect(slots.getByRole("button", { name: "No gemstone", exact: true })).toHaveCount(1);
  await expect(slots).not.toContainText("Barbed Defense");
  // The circle slot offers circle gemstones only.
  await slots.getByRole("button", { name: "No gemstone", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Boss Slayer" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Barbed Defense" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Boss Slayer" }).click();
  await expect.poll(() => lastPicks(page)).toEqual([BOSS_SLAYER]);
});

test("a roster read before the slots were still shows the gemstones its rows name", async ({
  page,
}) => {
  // Kael's worn Unholy Grail has no slot read; the rows name a Foekiller,
  // and the relic kind's slots are unknown, so the row's kind is the slot.
  await openWith(page, storeWithMaskOfRage(undefined), [
    row({ skillId: 4000036, name: "Stone Skill 4000036", dmul: 0.05 }),
  ]);
  const card = relicCard(page);
  await expect(card.getByText("Foekiller", { exact: true }).first()).toBeVisible();
  await expect(card).not.toContainText("No gemstones read yet");
});
