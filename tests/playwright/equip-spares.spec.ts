/**
 * "Fill empty slots with unequipped gear": the Champions
 * page's context menu parks unequipped pieces on the selection to free vault
 * space, through the shared equip-plan dialog. These cover the three seams:
 * the assignment order (worst first: an untagged piece goes before the
 * auto-tag's keeper even at a higher level), the
 * preview→confirm write path (read-only rule), and the no-plan outcome
 * (a note, never an empty dialog).
 */
import { expect, test } from "./fixtures";
import { championRow, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { champCell } from "./roster";

/** The spec's OWN tag vocabulary: the keeper rule keys on whatever
 *  `tags.autoTag.tag` names, so the fixture ships an explicit tags
 *  model instead of assuming a default tag's id from its list position
 *  (model.ts documents that nothing else may know that). */
const KEEPER_TAG = 7001;
const SPEC_TAGS = {
  list: [{ id: KEEPER_TAG, label: "Optimized for", color: "#4e9af1", hidden: false }],
  champions: {},
  gear: { "9102": [KEEPER_TAG] },
  autoTag: { topN: 1, tag: KEEPER_TAG },
};

/** A store artifact row in the decoder's own shape (the mock's default rows
 *  predate it and carry no wearable gear). */
function artifactRow(id: number, kindId: number, level: number) {
  return {
    id,
    kindId,
    rankId: 5,
    rarityId: 4,
    setKindId: 1,
    level,
    ascendLevel: 0,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

/** Kael (60) wears nothing; two spare helmets sit in the vault. The LOWER
 *  level one carries the auto-tag's tag, so worst-first must still park the
 *  untagged level-16 one and keep the keeper in the vault. */
function spareDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9101, 1, 16), artifactRow(9102, 1, 8)] },
    champions: { champions: [championRow(60, 1001, {})] },
    tags: SPEC_TAGS,
  };
}

test("right-click → fill parks the untagged piece first and equips only on confirm", async ({
  page,
}) => {
  const step = {
    slot: 1,
    artifactId: 9101,
    displaced: 0,
    fromHero: 0,
    action: "equip",
    done: false,
    error: null,
  };
  await mockTauri(page, {
    overrides: {
      store_get: spareDump(),
      preview_equip_batch: [
        { heroId: 60, outcome: { planned: true, route: "bulk", steps: [step] }, error: null },
      ],
      execute_equip: { planned: false, route: "bulk", steps: [{ ...step, done: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fill empty slots with unequipped gear" }).click();

  // The dialog shows the bridge's own plan — the UNTAGGED spare took the slot
  // despite its higher level; the keeper stays in the vault, and nothing is written yet. The whole batch
  // plans in ONE call.
  await expect(page.getByText("1 piece would move", { exact: false })).toBeVisible();
  const planned = (await readInvokeLog(page)).filter((c) => c.command === "preview_equip_batch");
  expect(planned.length).toBe(1);
  expect(planned[0].args).toMatchObject({ targets: [{ heroId: 60, ids: [9101] }] });
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");

  // The family toggles narrow the fill: only helmets are spare here, so
  // turning Artifacts off empties the plan (and says why), turning it back
  // on re-plans — each flip is a fresh read-only preview.
  const artifacts = page.getByRole("checkbox", { name: "Artifacts", exact: true });
  await expect(page.getByRole("checkbox", { name: "Accessories" })).toBeChecked();
  await expect(artifacts).toBeChecked();
  await artifacts.click();
  await expect(artifacts).not.toBeChecked();
  await expect(
    page.getByText("No unequipped piece fits the ticked slots", { exact: false }),
  ).toBeVisible();
  await artifacts.click();
  await expect(artifacts).toBeChecked();
  await expect(page.getByText("1 piece would move", { exact: false })).toBeVisible();
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");

  // The explicit confirm is the ONLY door to the write.
  await page.getByRole("dialog").getByRole("button", { name: "Equip", exact: true }).click();
  await expect(page.getByText("1 of 1 piece moved")).toBeVisible();
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "execute_equip");
  expect(writes.length).toBe(1);
  expect(writes[0].args).toMatchObject({ heroId: 60, ids: [9101] });
});

test("with nothing assignable the menu reports a note, never an empty dialog", async ({ page }) => {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        // The one piece is WORN (owner = Kael) — there is no spare pool.
        artifacts: { artifacts: [artifactRow(9101, 1, 16)] },
        champions: { champions: [championRow(60, 1001, { "1": 9101 })] },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fill empty slots with unequipped gear" }).click();

  await expect(page.getByText("No empty slot fits an unequipped piece.")).toBeVisible();
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("preview_equip_batch");
});

test("offline, the fill action is disabled and says what it needs", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: spareDump(),
      bridge_health: { state: "offline", logged_in: false, scene: null },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await champCell(page, "Kael").click({ button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "Fill empty slots with unequipped gear" }),
  ).toHaveAttribute("aria-disabled", "true");
});
