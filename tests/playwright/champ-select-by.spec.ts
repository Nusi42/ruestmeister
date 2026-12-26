/**
 * The champion list's selection verbs: the header
 * carries all / invert / clear and a checklist button beside the grid/table
 * switch. The menu lists the teams and the used tags
 * (not the header's verbs again): ticking one selects every member, ticks
 * combine, a partly selected set shows a dash, each row's deselect button
 * takes the set out directly, and Ctrl-click ticks the whole section. A long
 * menu has a filter that finds a team by one of its champions. Clear sits at
 * the foot. Same table in the Champions page and the picker dialog, so one
 * host proves the gestures.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { SUBJECT_BUTTON } from "./picker";
import { champCell } from "./roster";

/** "Arena" is tag id 0 — the first of the defaults a fresh account shows. */
const ARENA = 0;

/** Kael (60) is tagged Arena; Athel (61) sits in the "CB team" preset. Two
 *  disjoint one-member sets, so their union is visible in the header count. */
function taggedDump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    tags: { champions: { "60": [ARENA] } },
    teams: {
      order: ["p1"],
      teams: {
        p1: {
          name: "CB team",
          color: "#4e9af1",
          entries: { "61": { savedAt: 1, gear: {} } },
        },
      },
    },
  };
}

test("ticking presets and tags selects their members, ticks combine", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: taggedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Teams · 1", { exact: true })).toBeVisible();
  await expect(menu.getByText("Tags · 1", { exact: true })).toBeVisible();

  // The preset selects Athel: the header counts one.
  await menu.getByRole("menuitem", { name: /CB team/ }).click();
  await expect(page.getByText("1 selected")).toBeVisible();

  // The tag ADDS Kael — sets combine (the menu stayed open).
  await menu.getByRole("menuitem", { name: /Arena/ }).click();
  await expect(page.getByText("2 selected")).toBeVisible();

  // Unticking the preset takes only its member back out.
  await menu.getByRole("menuitem", { name: /CB team/ }).click();
  await expect(page.getByText("1 selected")).toBeVisible();

  // Clear starts over; the menu stays for the next pick.
  await menu.getByRole("menuitem", { name: "Clear selection" }).click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(menu).toBeVisible();
});

test("the header's verbs stay in the header, Clear at the menu's foot", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: taggedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Select all|Invert selection/ })).toHaveCount(0);
  const clear = menu.getByRole("menuitem", { name: /Clear selection/ });
  await expect(clear).toBeDisabled();
  await menu.getByRole("menuitem", { name: /CB team/ }).click();
  await expect(clear).toBeEnabled();
  await expect(clear).toContainText("1");
});

/** Eight teams — enough for the filter — with Kael alone in the last. */
function manyTeams() {
  const dump = taggedDump();
  const teams: Record<string, unknown> = {};
  for (let i = 1; i <= 8; i++)
    teams[`p${i}`] = {
      name: i === 8 ? "Kael's team" : `Team ${i}`,
      entries: { [i === 8 ? "60" : "61"]: { savedAt: 1, gear: {} } },
    };
  dump.teams = { order: Object.keys(teams), teams } as typeof dump.teams;
  return dump;
}

test("the filter finds a team by a champion; Ctrl-click ticks the section", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: manyTeams() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  await page.getByPlaceholder("Filter by name or champion").fill("athel");
  // Athel is in the first seven teams; Kael's team and the Arena tag drop out.
  await expect(menu.getByRole("menuitem", { name: /^Team \d/ })).toHaveCount(7);
  await expect(menu.getByRole("menuitem", { name: /Kael's team|Arena/ })).toHaveCount(0);
  await page.getByPlaceholder("Filter by name or champion").fill("");

  // Ctrl-click one team: every team takes its tick, the tag does not.
  await menu.getByRole("menuitem", { name: /Team 3/ }).click({ modifiers: ["Control"] });
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: /Kael's team/ }).getByRole("checkbox"),
  ).toBeChecked();
  await expect(menu.getByRole("menuitem", { name: /Arena/ }).getByRole("checkbox")).toBeChecked();
  // Ctrl-click again takes every team back out.
  await menu.getByRole("menuitem", { name: /Team 3/ }).click({ modifiers: ["Control"] });
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

test("teams stand under their groups, as on the Teams page", async ({ page }) => {
  // Teams 1-3 in a "Clan Boss" group, the rest ungrouped.
  const dump = manyTeams();
  const t = dump.teams as unknown as {
    teams: Record<string, Record<string, unknown>>;
    groups?: unknown[];
  };
  t.groups = [{ id: "g1", name: "Clan Boss" }];
  for (const id of ["p1", "p2", "p3"]) t.teams[id]!.group = "g1";
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Clan Boss · 3", { exact: true })).toBeVisible();
  await expect(menu.getByText("Ungrouped · 5", { exact: true })).toBeVisible();

  // The group's name finds its teams.
  await page.getByPlaceholder("Filter by name or champion").fill("clan boss");
  await expect(menu.getByRole("menuitem", { name: /^Team [123]/ })).toHaveCount(3);
  await expect(menu.getByRole("menuitem", { name: /Kael's team/ })).toHaveCount(0);
  await page.getByPlaceholder("Filter by name or champion").fill("");

  // Ctrl-click ticks the group, not every team: Kael's team stays out.
  await menu.getByRole("menuitem", { name: /Team 2/ }).click({ modifiers: ["Control"] });
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: /Kael's team/ }).getByRole("checkbox"),
  ).not.toBeChecked();
});

test("a partly selected set shows a dash and its deselect button takes it out", async ({
  page,
}) => {
  // Arena marks BOTH champions, so a hand-picked Kael leaves it half selected.
  const dump = taggedDump();
  dump.tags = { champions: { "60": [ARENA], "61": [ARENA] } };
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await champCell(page, "Kael").click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  const arena = menu.getByRole("menuitem", { name: /Arena/ });
  const box = arena.getByRole("checkbox");
  // Half selected: the dash, not a tick — and the − is live.
  await expect(box).not.toBeChecked();
  await expect(box).toHaveAttribute("data-indeterminate", "true");
  const minus = arena.getByRole("button", { name: "Deselect Arena" });
  await expect(minus).toBeEnabled();

  // A click on the row COMPLETES the set …
  await arena.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(box).toBeChecked();
  // … and the − takes the whole set out, from any state.
  await minus.click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(box).not.toBeChecked();
  await expect(box).not.toHaveAttribute("data-indeterminate", "true");
  // With nothing of the set left to take out, the button is gone (hidden,
  // its place kept, so a dimmed minus never reads as a dash).
  await expect(minus).toBeHidden();
});

test("a filtered-out member still selects, and the count says so", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: taggedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // Search narrows the list to Kael; the preset's member (Athel) is hidden.
  await page.getByPlaceholder("Search name…").fill("Kael");
  await expect(page.getByText("1 of 2 champions")).toBeVisible();

  await page.getByRole("button", { name: "Select by team or tag" }).click();
  const menu = page.getByRole("menu");
  const preset = menu.getByRole("menuitem", { name: /CB team/ });
  await expect(preset).toContainText("0/1");
  await preset.getByText("0/1").hover();
  await expect(page.getByRole("tooltip")).toContainText("1 of the 1 are filtered out");
  await preset.click();
  // A set is its members, shown or not.
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(preset).toContainText("1/1");
});

test("the picker dialog carries the same buttons", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: taggedDump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  // The dialog SEEDS its ticks from the champion on screen,
  // so Clear has something to clear — and clearing it is what
  // says the button is the roster's own and not a dialog-shaped lookalike.
  await dialog.getByRole("button", { name: "Clear selection" }).click();
  await expect(dialog.getByRole("button", { name: "Clear selection" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Select by team or tag" }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: /Arena/ }).click();
  // The open menu hides the dialog from the accessibility tree — close it
  // first, then read the dialog's own count.
  await page.keyboard.press("Escape");
  await expect(dialog.getByText("1 selected")).toBeVisible();
});
