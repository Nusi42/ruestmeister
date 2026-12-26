/**
 * A pointer drag the way dnd-kit needs to see one: press on the source,
 * travel past the pointer sensor's activation distance so the press becomes
 * a drag and not a click, cross to the target in steps so every droppable on
 * the way gets its `over`, release. `locator.dragTo` fires one synthetic
 * move and dnd-kit never activates on it.
 *
 * Shared by every board that drags — the plan board's targets, the Teams
 * rail's rows and headings — so a change in how the sensors are tuned lands
 * in one place.
 */
import type { Locator, Page } from "@playwright/test";

/** Past `PointerSensor`'s `activationConstraint.distance` (a few px) with
 *  room to spare, and short of anything a row could be mistaken for. */
const ACTIVATION_NUDGE = 12;
/** Moves between source and target, so intermediate droppables see the
 *  pointer pass — a single jump can land without an `over`. */
const TRAVEL_STEPS = 8;
/** dnd-kit swallows every `click` for 50 ms after a drop (its pointer sensor
 *  keeps a capturing listener on the document that long, so the release is
 *  never read as a press on whatever lies under it). No user clicks that
 *  fast; a spec does, and the button it clicks right after a drag hears
 *  nothing. The drag is over once that window is. */
const CLICK_GUARD_MS = 100;

/** Two animation frames: what the page needs to render what a pointer event
 *  just changed. dnd-kit names the zone under the pointer (`over`) in the
 *  render AFTER a move, and a board opens its drop zones in the render after
 *  the drag starts. A release in the same instant as the last move dropped
 *  onto the zone of the move BEFORE it, or onto nothing. A person's pointer
 *  rests on the target before they let go, so the drag rests too. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
}

/** Drags the centre of `from` onto the centre of `to`. A target that only
 *  exists while a drag runs — the drop-to-delete bar — is measured once the
 *  drag has started. */
export async function pointerDrag(
  page: Page,
  from: Locator,
  to: Locator,
  /** ms the pointer rests on the target before letting go — long enough
   *  for auto-scroll to run under it. */
  rest = 0,
): Promise<void> {
  // A face low in a scrolling rail can sit half below the window: the mouse
  // must start ON it, so both ends are brought into view first.
  // A target that is there before the drag is measured BEFORE it: once a
  // sortable list is dragging, its rows shift towards where the drop would
  // land, and the target would be read where it slid to.
  const early = (await to.count()) > 0;
  if (early) await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  if (!a) throw new Error("drag: source is not laid out");
  const before = early ? await to.boundingBox() : null;
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move(ax + ACTIVATION_NUDGE, ay);
  // The drag has started: its drop zones open in the next render.
  await settle(page);
  const b = before ?? (await to.boundingBox());
  if (!b) throw new Error("drag: target is not laid out");
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  await page.mouse.move(bx, by, { steps: TRAVEL_STEPS });
  await settle(page);
  // One more move where the pointer rests: the zone under it is measured and
  // named against the board as it now stands, then the release reads it.
  await page.mouse.move(bx, by + 1);
  await settle(page);
  if (rest > 0) {
    await page.waitForTimeout(rest);
    await page.mouse.move(bx, by);
    await settle(page);
  }
  await page.mouse.up();
  await page.waitForTimeout(CLICK_GUARD_MS);
}
