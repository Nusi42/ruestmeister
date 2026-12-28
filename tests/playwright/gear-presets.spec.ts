/**
 * Gear presets: named snapshots of worn gear. Saving
 * happens on the Champions page (right-click → "Add to team"); the
 * Presets page lists them, computes drift offline, and restores a team through
 * the preview→confirm equip pipeline. These cover the three seams: the save
 * gesture, the manager's drift verdicts, and the batch apply's write path
 * (which must stay behind an explicit confirm — the read-only rule).
 */
import { expect, test } from "./fixtures";
import {
  artifactRow,
  championRow,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";
import { champCell } from "./roster";

/** A store artifact row in the decoder's own shape (the mock's default rows
 *  predate it and carry no wearable gear). */
/** Slots 2-7, worn and saved alike: a saved gear that leaves a usable slot
 *  empty has a state of its own. */
const FILL = { "2": 9012, "3": 9013, "4": 9014, "5": 9015, "6": 9016, "7": 9017 };
const fillRows = Object.entries(FILL).map(([slot, id]) => artifactRow(id, Number(slot)));

/** Kael (60) wears #9001; Athel (61) wears #9002. The stored preset says Kael
 *  should wear #9002 — one drifted slot whose piece sits on Athel. */
function driftedDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1), ...fillRows] },
    champions: {
      champions: [
        championRow(60, 1001, { "1": 9001, ...FILL }),
        championRow(61, 1022, { "1": 9002 }),
      ],
    },
    teams: {
      order: ["p1"],
      teams: {
        p1: {
          name: "CB team",
          color: "#4e9af1",
          entries: { "60": { savedAt: 1, gear: { "1": 9002, ...FILL } } },
        },
      },
    },
  };
}

test("sidebar: Teams sits between Gear and Optimizer", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  const y = async (name: string) => {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toBeVisible();
    return (await button.boundingBox())?.y ?? -1;
  };
  // Teams moved ahead of the Optimizer: build the
  // team, then tune it.
  const teams = await y("Teams");
  expect(teams).toBeGreaterThan(await y("Gear"));
  expect(teams).toBeLessThan(await y("Optimizer"));
});

test("saving a selection to a new preset from the Champions page", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // Right-click targets the row and opens the tag/preset menu.
  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to team" }).click();
  await page.getByRole("button", { name: "New team…" }).click();

  // The naming dialog defaults to the selection ("Kael"); rename and add.
  const name = page.getByLabel("Team name");
  await expect(name).toHaveValue("Kael");
  await name.fill("Arena defense");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  // Confirmation names the count and the preset; the write reached the store.
  await expect(page.getByText("Added 1 champion to Arena defense")).toBeVisible();
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  expect(saved.length).toBe(1);
  const payload = saved[0].args.teams as {
    order: string[];
    teams: Record<string, { name: string; entries: Record<string, unknown> }>;
  };
  expect(payload.order.length).toBe(1);
  expect(payload.teams[payload.order[0]].name).toBe("Arena defense");
  expect(Object.keys(payload.teams[payload.order[0]].entries)).toEqual(["60"]);

  // "View" jumps to the manager. (The canned store_get cannot return the
  // write, so the preset itself is not asserted here — the drift spec below
  // covers the manager's rendering from a stored preset.)
  await page.getByRole("button", { name: "View", exact: true }).click();
  // Named twice like every page: the sidebar entry and the app-bar title.
  await expect(page.getByText("Teams", { exact: true })).toHaveCount(2);
});

test("the manager shows drift and applies through preview + confirm", async ({ page }) => {
  const step = {
    slot: 1,
    artifactId: 9002,
    displaced: 9001,
    fromHero: 61,
    action: "equip",
    done: false,
    error: null,
  };
  await mockTauri(page, {
    overrides: {
      store_get: driftedDump(),
      preview_equip_batch: [
        { heroId: 60, outcome: { planned: true, route: "bulk", steps: [step] }, error: null },
      ],
      execute_equip: { planned: false, route: "bulk", steps: [{ ...step, done: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // The list card carries the one-glance verdict (the detail's section title
  // names it a second time — an embedded collection names itself). The MEMBER
  // card states its own state as a colour glyph rather than words,
  // so the count lives on that glyph's hover label.
  await expect(page.getByText("CB team").first()).toBeVisible();
  await expect(page.getByText("1 drifted").first()).toBeVisible();
  // The member's amber glyph names its own count in the accessibility tree.
  await expect(page.getByRole("img", { name: "1 slot drifted" }).first()).toBeVisible();

  // Browsing must not touch the game (read-only rule).
  const before = (await readInvokeLog(page)).map((c) => c.command);
  expect(before).not.toContain("preview_equip_batch");
  expect(before).not.toContain("execute_equip");

  // Equip: plan first (read-only, the whole batch in ONE call), nothing
  // written yet. (One member restores, so the dialog takes its
  // single-champion voice — no "across N champions".)
  await page.getByRole("button", { name: "Equip team" }).click();
  await expect(page.getByText("1 piece would move", { exact: false })).toBeVisible();
  const planned = (await readInvokeLog(page)).filter((c) => c.command === "preview_equip_batch");
  expect(planned.length).toBe(1);
  expect(planned[0].args).toMatchObject({
    targets: [{ heroId: 60, ids: [9002, ...Object.values(FILL)] }],
  });
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");

  // The explicit confirm is the ONLY door to the write — one Equip vocabulary
  // across the optimizer, the presets and the spare-gear flow.
  await page.getByRole("dialog").getByRole("button", { name: "Equip", exact: true }).click();
  await expect(page.getByText("1 of 1 piece moved")).toBeVisible();
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "execute_equip");
  expect(writes.length).toBe(1);
  expect(writes[0].args).toMatchObject({ heroId: 60, ids: [9002, ...Object.values(FILL)] });
});

/** Kael captured with a plain 900-HP sheet; the worn piece grants 50 HP, the
 *  saved one 90 — the card's saved column must read 940 beside 900 now (the
 *  page computes saved = now − worn gear + saved gear, sets included). */
function statfulDriftedDump() {
  const dump = driftedDump() as Record<string, unknown>;
  // battle.fixedScale (SSOT) — piece stat blocks are fixed-point i64s.
  const FS = 4294967296;
  const hp = (id: number, value: number) => ({
    ...artifactRow(id, 1),
    primary: { id: 1, isAbsolute: 1, statValue: value * FS, glyphValue: 0, mValue: 0 },
  });
  dump.artifacts = { artifacts: [hp(9001, 50), hp(9002, 90)] };
  dump.bonuses = { heroes: { "60": { base: { Health: 900 }, total: {} } } };
  return dump;
}

test("a drifted card names the gear holder and shows saved | now stats", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: statfulDriftedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // Who an Apply would undress: Athel wears the saved piece right now — the
  // holder chip IS the caption (no "saved gear now on" label).
  await expect(page.getByText("Athel", { exact: true })).toBeVisible();

  // Now | saved, headerless — the drifted HP differs between the columns.
  // TWO cells read 900 and two read 940: the HP row, and the eHP row under it
  // (this champion has no DEF, so her eHP IS her HP — see the eHP assertions
  // below). Counted rather than matched loosely, so the derived rows landing
  // beside the stat rows is itself part of what this asserts.
  await expect(page.getByText("900", { exact: true })).toHaveCount(2);
  await expect(page.getByText("940", { exact: true })).toHaveCount(2);
});

test("a member card carries the derived eHP and Damage readings", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: statfulDriftedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // The two derived readings sit under the eight axes —
  // the same pair the Champions table carries, so a preset can be judged on
  // what the gear is FOR rather than on eight raw numbers.
  await expect(page.getByText("eHP", { exact: true })).toBeVisible();
  await expect(page.getByText("Damage", { exact: true })).toBeVisible();

  // Kael (60) has a damage reading in the mock; it is the NOW column's, and
  // the saved column dashes because no reading exists for gear she is not
  // wearing.
  await expect(page.getByText("412,500", { exact: true })).toBeVisible();
});

test("the rail searches teams and the member filter narrows by gear state", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: driftedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // Rail search narrows by name; a miss says so instead of blanking.
  const railSearch = page.getByPlaceholder("Filter teams or champions…");
  await railSearch.fill("zzz");
  await expect(page.getByText("No team matches.")).toBeVisible();
  await railSearch.fill("cb");
  await expect(page.getByText("CB team").first()).toBeVisible();
  await railSearch.fill("");

  // The gear-state facet lives in the shared Filter popover: Kael is
  // drifted, so "As saved" would match nobody — an option no member can reach
  // is DISABLED in place (never hidden: the panel keeps its layout), while
  // "Drifted" stays live.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByRole("button", { name: "As saved" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Drifted" })).toBeEnabled();
  await page.keyboard.press("Escape");
});

test("a preset already worn reads in sync and cannot apply", async ({ page }) => {
  const dump = driftedDump();
  // Kael wears exactly the saved pieces — no drift anywhere.
  (dump.champions as { champions: unknown[] }).champions = [
    championRow(60, 1001, { "1": 9002, ...FILL }),
    championRow(61, 1022, {}),
  ];
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();

  // The member card's green glyph says it now, named in the a11y tree.
  await expect(page.getByRole("img", { name: "As saved" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Equip team" })).toBeDisabled();
});
