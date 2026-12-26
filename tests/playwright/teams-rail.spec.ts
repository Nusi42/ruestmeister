/**
 * The Teams page's rail: what a row says a team CARRIES, and the splitter
 * that sizes the list or folds it away.
 *
 * - A team with a battle plan, and one with optimizer settings, each wear a
 *   mark of their own — a team with neither wears none.
 * - Open, NOTHING is drawn between the list and the page: the boundary is an
 *   invisible strip. Folded, a chevron appears on the page's edge — a folded
 *   list leaves nothing else to say it exists — and it is the way back.
 * - A drag let go far under the list's minimum FOLDS it; one let go just
 *   under it rests AT the minimum. There is no width in between.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

const KAEL_ID = 60;

const STORE = storeWithTeams({
  bare: teamOf([KAEL_ID], { name: "Bare" }),
  planned: teamOf([KAEL_ID], {
    name: "Planned",
    battle: { plan: [{ kind: "auto", id: "a1" }] },
  }),
  tuned: teamOf([KAEL_ID], {
    name: "Tuned",
    plan: {
      members: [{ heroId: KAEL_ID, presetId: null, settings: { ehpPriority: 50 } }],
      enemy: null,
      context: null,
      pool: null,
      reserveTop: 1,
    },
  }),
});

async function openTeams(page: Page) {
  await mockTauri(page, { overrides: { store_get: STORE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByRole("button", { name: /^Bare/ })).toBeVisible();
}

test("a row marks a battle plan and optimizer settings, each with its own glyph", async ({
  page,
}) => {
  await openTeams(page);
  const row = (name: RegExp) => page.getByRole("button", { name });
  await expect(row(/^Planned/).getByLabel("Has a battle plan")).toBeVisible();
  await expect(row(/^Planned/).getByLabel("Has Optimizer settings")).toHaveCount(0);
  await expect(row(/^Tuned/).getByLabel("Has Optimizer settings")).toBeVisible();
  await expect(row(/^Tuned/).getByLabel("Has a battle plan")).toHaveCount(0);
  await expect(row(/^Bare/).getByLabel(/^Has /)).toHaveCount(0);
});

/** Folds the list the way a mouse does it without dragging: a double click
 *  on the boundary (off-centre — folded, the grip sits at its middle). */
async function foldList(page: Page) {
  await page.getByRole("separator").dblclick({ position: { x: 2, y: 20 }, force: true });
  await expect(page.getByRole("button", { name: "Show the team list" })).toBeVisible();
}

test("open, the boundary draws nothing; folded, a chevron is the way back", async ({ page }) => {
  await openTeams(page);
  const grip = page.getByRole("separator").getByRole("button");
  // No grip while the list is on screen: the list says it is there.
  await expect(grip).toHaveCount(0);

  await foldList(page);
  await expect(page.getByRole("button", { name: /^Bare/ })).toBeHidden();
  await expect(grip).toHaveCount(1);
  await grip.click();
  await expect(page.getByRole("button", { name: /^Bare/ })).toBeVisible();
  await expect(grip).toHaveCount(0);
});

/** Press at the separator's boundary (or on its grip) and let go `dx` away. */
async function dragBy(page: Page, dx: number, onGrip = false) {
  const bar = page.getByRole("separator");
  const at = onGrip ? bar.getByRole("button") : bar;
  const box = (await at.boundingBox())!;
  const x = box.x + box.width / 2;
  // Off the grip unless it is the grip being dragged.
  const y = onGrip ? box.y + box.height / 2 : box.y + 20;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 5 });
  await page.mouse.up();
}

test("a drag far under the minimum folds the list; just under it rests at the minimum", async ({
  page,
}) => {
  await openTeams(page);
  const bar = page.getByRole("separator");

  // 200 wide; 80 narrower is under the 140 minimum, but nowhere near folding…
  await dragBy(page, -80);
  expect(await bar.getAttribute("aria-valuenow")).toBe("140");
  await expect(page.getByRole("button", { name: /^Bare/ })).toBeVisible();

  // …and another 100 is far under it: the list is put away.
  await dragBy(page, -100);
  expect(await bar.getAttribute("aria-valuenow")).toBe("0");
  await expect(page.getByRole("button", { name: "Show the team list" })).toBeVisible();
});

test("the grip drags the list back out, and a drag is never taken for a press", async ({
  page,
}) => {
  await openTeams(page);
  const bar = page.getByRole("separator");
  await foldList(page);
  // A press would re-open it at the 200 it was folded from; this TRAVELLED,
  // so it is sized to where it was let go instead.
  await dragBy(page, 260, true);
  expect(await bar.getAttribute("aria-valuenow")).toBe("260");
  await expect(page.getByRole("button", { name: /^Bare/ })).toBeVisible();

  // …and the next plain press is a press again: back at the width it had.
  await foldList(page);
  await bar.getByRole("button").click();
  expect(await bar.getAttribute("aria-valuenow")).toBe("260");
});

test("folded, the list and its splitter take no room at all", async ({ page }) => {
  await openTeams(page);
  // Where the list starts is where the team must start once it is gone.
  const listLeft = (await page.getByPlaceholder("Filter teams or champions…").boundingBox())!.x;
  await foldList(page);

  expect((await page.getByRole("separator").boundingBox())!.width).toBe(0);
  const teamLeft = (await page.getByRole("tab", { name: "Team", exact: true }).boundingBox())!.x;
  expect(Math.abs(teamLeft - listLeft)).toBeLessThanOrEqual(2);
});

test("folded, the chevron stands ON the navigation bar, covering none of the page", async ({
  page,
}) => {
  // Not in the page's padding and not over its content:
  // a tab hanging inside the nav's right edge. It is measured
  // from the page's scroll box, which would clip it were it drawn inside.
  await openTeams(page);
  await foldList(page);
  const tab = (await page.getByRole("button", { name: "Show the team list" }).boundingBox())!;
  const nav = (await page.getByRole("navigation").boundingBox())!;
  const team = (await page.getByRole("tab", { name: "Team", exact: true }).boundingBox())!;
  expect(tab.x).toBeGreaterThanOrEqual(nav.x);
  // Its right edge is the nav's own (the rule between nav and page is 1px).
  expect(Math.abs(tab.x + tab.width - (nav.x + nav.width))).toBeLessThanOrEqual(2);
  expect(tab.x + tab.width).toBeLessThan(team.x);
});

test("a drag moves the list itself and tells the page once, on release", async ({ page }) => {
  // A state write per pointer move rendered the whole page per move — and
  // again when the page beside the list saw itself resized — so on a real
  // account the boundary fell seconds behind the pointer and felt stuck.
  await openTeams(page);
  const bar = page.getByRole("separator");
  const box = (await bar.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + 20;
  const list = page.getByPlaceholder("Filter teams or champions…");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 100, y, { steps: 8 });
  // Still held: the list already stands at the new width…
  await expect.poll(async () => Math.round((await list.boundingBox())!.width)).toBe(300);
  await expect(bar).toHaveAttribute("aria-valuenow", "300");
  await page.mouse.up();
  // …and keeps it once the page has been told.
  await expect.poll(async () => Math.round((await list.boundingBox())!.width)).toBe(300);
});

test("F2 renames the team the rail is on", async ({ page }) => {
  await openTeams(page);
  await page.getByRole("button", { name: /^Planned/ }).click();
  await page.keyboard.press("F2");
  const name = page.getByRole("dialog").getByRole("textbox");
  await expect(name).toHaveValue("Planned");
  // The name field has the focus with the name selected: typing replaces it.
  await expect(name).toBeFocused();
  await page.keyboard.type("Renamed");
  await expect(name).toHaveValue("Renamed");
});

test("the Battle plan leaves the team list standing", async ({ page }) => {
  await openTeams(page);
  await page.getByRole("button", { name: /^Planned/ }).click();
  await page.getByRole("tab", { name: "Battle plan", exact: true }).click();
  await expect(page.getByPlaceholder("Filter teams or champions…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show the team list" })).toHaveCount(0);
});

test("F2 renames the team from anywhere on it, and never from a field, a menu or nothing", async ({
  page,
}) => {
  await openTeams(page);
  await page.getByRole("button", { name: /^Planned/ }).click();
  // Focus leaves the rail for the team's own content.
  // The tab, by its role: "Battle plan" also names a battle mode now.
  await page.getByRole("tab", { name: "Battle plan", exact: true }).click();
  await page.keyboard.press("F2");
  const dialog = page.getByRole("dialog");
  const name = dialog.getByRole("textbox");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Planned");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // In the rail's filter F2 is the field's own. The Battle plan leaves
  // the list standing beside it.
  await page.getByPlaceholder("Filter teams or champions…").click();
  await page.keyboard.press("F2");
  await expect(dialog).toHaveCount(0);

  // Nothing selected: nothing to rename.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("F2");
  await expect(dialog).toHaveCount(0);

  // An open menu keeps the key.
  await page.getByRole("button", { name: /^Planned \d/ }).click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("F2");
  await expect(dialog).toHaveCount(0);
});

test("Rename… from the row's menu lands in the name field too", async ({ page }) => {
  await openTeams(page);
  await page.getByRole("button", { name: /^Planned/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const name = page.getByRole("dialog").getByRole("textbox");
  await expect(name).toHaveValue("Planned");
  // The closing menu hands the focus back to the rail; the field keeps it.
  await expect(name).toBeFocused();
  await page.keyboard.type("Renamed");
  await expect(name).toHaveValue("Renamed");
});

test("the boundary drags again and again, not just once", async ({ page }) => {
  // The first drag used to select the page's text on its way across, and the
  // second then began ON that selection — a native text drag, which cancels
  // the pointer and left the list stuck.
  await openTeams(page);
  const bar = page.getByRole("separator");
  await dragBy(page, 120);
  expect(await bar.getAttribute("aria-valuenow")).toBe("320");
  await dragBy(page, -60);
  expect(await bar.getAttribute("aria-valuenow")).toBe("260");
  await dragBy(page, 40);
  expect(await bar.getAttribute("aria-valuenow")).toBe("300");
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
});

test("after a fold and a drag back out, the boundary still drags", async ({ page }) => {
  // Folding once used to leave the boundary all but dead for the rest of the
  // sitting.
  await openTeams(page);
  // A DEV build leaves the page's text selectable (`theme.ts`), and that is
  // where this broke: the drag swept a selection across the page, and the
  // next press on the boundary landed ON it — a native text drag, which
  // cancels the pointer. The built app under test selects nothing, so the
  // spec turns selection back on to stand where the report was made.
  await page.addStyleTag({ content: "body, body * { user-select: text !important; }" });
  const bar = page.getByRole("separator");
  await dragBy(page, -190);
  expect(await bar.getAttribute("aria-valuenow")).toBe("0");
  await dragBy(page, 240, true);
  expect(await bar.getAttribute("aria-valuenow")).toBe("240");
  // The drag that went dead.
  await dragBy(page, 60);
  expect(await bar.getAttribute("aria-valuenow")).toBe("300");
  await dragBy(page, -100);
  expect(await bar.getAttribute("aria-valuenow")).toBe("200");
  // …and none of it selected anything on the way.
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
});

test("a release the window never heard about still ends the drag", async ({ page }) => {
  // Folding takes the pointer straight at the window's left edge, and a
  // button let go out there is never reported. The drag then stood forever:
  // its listeners ran against every later drag, and the list it had hidden in
  // the DOM was still open as far as the page knew — no list, and no chevron
  // to bring it back.
  await openTeams(page);
  const bar = page.getByRole("separator");
  await bar.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = (type: string, x: number, buttons: number) =>
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: r.top + 20,
        button: 0,
        buttons,
        pointerId: 1,
      });
    el.dispatchEvent(at("pointerdown", r.left + 8, 1));
    for (let i = 1; i <= 10; i++) window.dispatchEvent(at("pointermove", r.left + 8 - i * 25, 1));
    // …no pointerup. The pointer comes back with no button down.
    window.dispatchEvent(at("pointermove", r.left + 300, 0));
  });
  // The fold was COMMITTED, so the way back is on screen.
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  await expect(page.getByRole("button", { name: "Show the team list" })).toBeVisible();

  // And the next drags are the only ones running.
  await dragBy(page, 240, true);
  expect(await bar.getAttribute("aria-valuenow")).toBe("240");
  await dragBy(page, 60);
  expect(await bar.getAttribute("aria-valuenow")).toBe("300");
});
