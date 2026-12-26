/**
 * The equip dialog holds its shape ("any state change
 * causes the layout to change — inside it it's a mystery box").
 *
 * The contract equipPlan.tsx states: the body is a FIXED box, split into a
 * header (title · reserved headline · the caller's controls), a SCROLLING
 * middle (every alert, then the cards or the map) and a footer (one reserved
 * note line · the verbs at reserved widths). Only the middle may change.
 *
 * So this spec MEASURES rather than reads: it walks a batch through
 * checking → confirm → walking → done and asserts the title, the verb row and
 * both buttons sit at the same coordinates in every phase — the alerts and
 * notes that arrive along the way land in the scroller, where they belong.
 * A phase whose text is longer than the last one is exactly how the old
 * layout jumped, so the assertions are on pixels, not on words.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import { BACKEND_MSG } from "../../src/appMessages";
import { artifactRow, championRow, DEFAULT_RESPONSES, fails, mockTauri, slow } from "./tauri-mock";
import { champCell } from "./roster";

/** A team of `members` champions, each wearing the NEXT one's helmet, so
 *  every member drifts and the batch has that many champions to walk. Two is
 *  enough to watch the phases; a dozen is what makes the pane scroll. */
function rotatedDump(members: number) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const ids = Array.from({ length: members }, (_, i) => 60 + i);
  const piece = (heroId: number) => 9000 + (heroId - 60);
  // Each member should end up wearing the next member's piece.
  const wanted = (heroId: number) => piece(ids[(ids.indexOf(heroId) + 1) % ids.length]);
  return {
    ...base,
    artifacts: { artifacts: ids.map((id) => artifactRow(piece(id), 1)) },
    champions: {
      champions: ids.map((id, i) => championRow(id, 1001 + (i % 2), { "1": piece(id) })),
    },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          name: "CB team",
          color: "#4e9af1",
          entries: Object.fromEntries(
            ids.map((id) => [String(id), { savedAt: 1, gear: { "1": wanted(id) } }]),
          ),
        },
      },
    },
  };
}

const step = (artifactId: number, fromHero: number) => ({
  slot: 1,
  artifactId,
  displaced: 0,
  fromHero,
  action: "equip",
  done: false,
  error: null,
});

/** A locator's whole rectangle: where it sits AND how big it is — a reflow
 *  moves one or the other, so the assertions compare all four. */
async function box(where: Locator) {
  const b = await where.boundingBox();
  if (!b) throw new Error("not laid out");
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    w: Math.round(b.width),
    h: Math.round(b.height),
  };
}

/** The landmarks the contract fixes: the title, the SCROLLING MIDDLE'S OWN
 *  BOX, and the phase's action.
 *
 *  The middle is measured as a zone, not by its content: an alert arriving
 *  pushes the cards down INSIDE it, which the contract allows — what must
 *  never move is the zone itself. It is also the only landmark that catches a
 *  header outgrowing its reserved headline, since the footer would not move
 *  (the middle absorbs the difference).
 *
 *  The action is the LAST button: Equip, then Stop, then Check and resume or
 *  Close all stand in the same reserved slot, so it is located by position —
 *  the labels are exactly what changes. */
async function landmarks(dialog: Locator) {
  return {
    title: await box(dialog.getByText("Equip team —", { exact: false })),
    middle: await box(dialog.locator('[data-zone="middle"]')),
    action: await box(dialog.getByRole("button").last()),
  };
}

/** Opens the team's equip dialog over a `members`-strong batch. `planMs` and
 *  `writeMs` hold each phase open long enough to be observed — a phase that
 *  resolves in the same tick cannot be measured. */
async function openBatch(page: Page, members = 2, planMs = 900, writeMs = 1200) {
  const ids = Array.from({ length: members }, (_, i) => 60 + i);
  const piece = (heroId: number) => 9000 + (heroId - 60);
  const wanted = (heroId: number) => piece(ids[(ids.indexOf(heroId) + 1) % ids.length]);
  await mockTauri(page, {
    overrides: {
      store_get: rotatedDump(members),
      // Slow enough to OBSERVE the planning phase — its short headline and
      // empty alert zone are what the later phases must not shift.
      preview_equip_batch: slow(
        ids.map((id) => ({
          heroId: id,
          outcome: {
            planned: true,
            route: "bulk",
            steps: [step(wanted(id), id === ids[ids.length - 1] ? ids[0] : id + 1)],
          },
          error: null,
        })),
        planMs,
      ),
      execute_equip_batch: slow(
        ids.map((id) => ({
          heroId: id,
          outcome: {
            planned: false,
            route: "bulk",
            steps: [
              { ...step(wanted(id), id === ids[ids.length - 1] ? ids[0] : id + 1), done: true },
            ],
          },
          error: null,
        })),
        writeMs,
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Equip team" }).click();
  return page.getByRole("dialog");
}
// 26 members: Stop lands between the two batch calls (25 per call), so
// "Check and resume" has someone left to offer.
test("a batch keeps its title and verbs in place through every phase", async ({ page }) => {
  const dialog = await openBatch(page, 26);

  // PLANNING — the first paint, before any plan came back.
  const checking = dialog.getByRole("button", { name: "Checking…" });
  await expect(checking).toBeVisible();
  const planning = await landmarks(dialog);

  // READY — the plan arrived: a headline that wraps where "Checking…" did
  // not, and the marked-slots note under the list.
  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  const ready = await landmarks(dialog);
  expect(ready).toEqual(planning);

  // APPLYING — the verb becomes Stop, the walk's counter appears beside it.
  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  const stop = dialog.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeEnabled();
  const applying = await landmarks(dialog);
  expect(applying).toEqual(planning);

  // DONE — Close beside a second verb, and a note of its own.
  await stop.click();
  await expect(dialog.getByRole("button", { name: "Check and resume" })).toBeVisible();
  const done = await landmarks(dialog);
  expect(done).toEqual(planning);
});

test("the dialog's own box never resizes", async ({ page }) => {
  const dialog = await openBatch(page, 26);
  await expect(dialog.getByRole("button", { name: "Checking…" })).toBeVisible();
  const planning = await box(dialog);

  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  expect(await box(dialog)).toEqual(planning);

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();
  expect(await box(dialog)).toEqual(planning);

  await dialog.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Check and resume" })).toBeVisible();
  expect(await box(dialog)).toEqual(planning);
});

test("a single-target dialog is a fixed box too", async ({ page }) => {
  const spare = {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    artifacts: { artifacts: [artifactRow(9101, 1)] },
    champions: { champions: [championRow(60, 1001, {})] },
  };
  const only = {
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
      store_get: spare,
      preview_equip_batch: [
        { heroId: 60, outcome: { planned: true, route: "bulk", steps: [only] }, error: null },
      ],
      execute_equip: { planned: false, route: "bulk", steps: [{ ...only, done: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fill empty slots with unequipped gear" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  const ready = await box(dialog);
  const equip = await box(dialog.getByRole("button", { name: "Equip", exact: true }));

  // The one champion's walk is a single call — the dialog goes straight to
  // done, which used to be its biggest jump (the note swapped and the
  // primary verb disappeared).
  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(dialog.getByText("1 of 1 piece moved")).toBeVisible();
  expect(await box(dialog)).toEqual(ready);
  // Nothing is left to confirm, so Close IS the phase's action and stands in
  // the action slot — the exact rectangle Equip stood in, not adrift in the
  // middle of the row beside an empty one.
  expect(await box(dialog.getByRole("button", { name: "Close" }))).toEqual(equip);
});

test("an offscreen card reserves exactly the height it renders at", async ({ page }) => {
  const dialog = await openBatch(page);
  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();

  // `contentVisibility: auto` lets an offscreen card skip layout and paint,
  // and `containIntrinsicSize` is the height the pane keeps for it until it
  // is painted. If the two disagree, the pane's scroll height changes as
  // cards materialise — scroll to the bottom of a long batch and it ticks
  // back up a beat later. They are compared here
  // rather than trusted to arithmetic: the reserved value was derived from
  // the gear map plus the status band, which left out the identity row's own
  // padding and hairline.
  const cards = dialog.locator("[data-hero]");
  await expect(cards).not.toHaveCount(0);
  for (const card of await cards.all()) {
    const rendered = (await card.boundingBox())?.height;
    const reserved = await card.evaluate(
      (el) => getComputedStyle(el).containIntrinsicSize ?? getComputedStyle(el).contain,
    );
    // Computed as "auto <n>px" — the remembered-size form.
    expect(reserved, "the card must reserve a height at all").toMatch(/\d/);
    expect(Math.round(rendered ?? 0)).toBe(Number(reserved.match(/(\d+(?:\.\d+)?)px/)?.[1]));
  }
});

test("once the user scrolls, the walk stops steering the pane", async ({ page }) => {
  // A batch long enough to scroll, walking fast enough that several members
  // land while the user is reading one card.
  const dialog = await openBatch(page, 10, 200, 300);
  await expect(dialog.getByRole("button", { name: "Equip", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Equip", exact: true }).click();

  const pane = dialog.locator('[data-zone="middle"]');
  const scrollTop = () => pane.evaluate((el) => Math.round(el.scrollTop));
  await expect(pane).toBeVisible();

  // A REAL wheel gesture, not a scripted scrollTo: the release keys on the
  // gesture, because our own scrollIntoView fires scroll events too.
  await pane.hover();
  await page.mouse.wheel(0, 4000);
  await expect.poll(scrollTop).toBeGreaterThan(0);
  const parked = await scrollTop();

  // Several champions land in the meantime. The walk may not move the pane
  // an inch: it was tugging the list back off whatever was being read.
  await expect(dialog.getByText("of 10 done", { exact: false })).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await scrollTop()).toBe(parked);
});

test("a full vault is one worded line, not a sentence per champion", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: rotatedDump(3),
      // What preview_equip_batch rejects with when the bridge says vaultFull.
      preview_equip_batch: fails(
        JSON.stringify({ key: BACKEND_MSG.EQUIP_NO_ROOM_ACCESSORIES, params: { free: "2" } }),
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Equip team" }).click();
  const alert = page.getByRole("dialog").getByRole("alert");
  await expect(alert).toHaveText(
    "3 champions couldn't be checked: There is no room for unequipped accessories. Free 2 slots.",
  );
});
