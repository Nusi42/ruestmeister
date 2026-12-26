/**
 * "Add to the queue" on the roster acts on EVERY ticked champion,
 * like the menu's other verbs. A champion the queue already holds does not
 * stop the rest from going in.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

const KAEL = {
  id: "a",
  kind: "single" as const,
  state: "done",
  heroId: 60,
  presetId: null,
  settings: null,
  // Solo: the roster adds a champion there, so this is the one "already queued".
  reserves: false,
  reserveTop: 0,
  outcome: { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces: [9001] },
  skipped: false,
};

test("every ticked champion goes in, past one already queued", async ({ page }) => {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.optimizerQueue = { entries: [KAEL], reserved: {}, held: {} };
  await mockTauri(page, { overrides: { store_get: d } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(page.getByText("2 selected")).toBeVisible();

  await page.getByRole("row").filter({ hasText: "Kael" }).click({ button: "right" });
  const add = page.getByRole("menuitem", { name: /Add to the queue/ });
  await expect(add).toContainText("2 champions");
  await add.click();

  // The last queue the app saved: Kael kept his one entry, Athel joined.
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter(
        (c) => c.command === "store_save_optimizer_queue",
      );
      const q = saves.at(-1)?.args.queue as { entries: { heroId: number }[] } | undefined;
      return q?.entries.map((e) => e.heroId).sort();
    })
    .toEqual([60, 61]);
});
