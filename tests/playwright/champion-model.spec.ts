/**
 * THE 3D VIEW OF A CHAMPION (docs/champion-models.md), off the Index's
 * right-click menu: what Rüstmeister adds around plaCast's viewer — the dialog,
 * its keys and switches, the forms, the panel beside the Index, the agent
 * tool. The packs are plaCast's made-up ones (plaCast/tests/packs.ts): one
 * triangle per form, a floor. How the viewer itself draws (sparks, glow,
 * shadows, a look that fails) is tested in plaCast (plaCast/tests/view.spec.ts).
 */
import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import { floor as floorPack, triangle as trianglePack } from "../../plaCast/tests/packs.ts";
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { pageOverflow } from "./settle";
import {
  byArg,
  bytes,
  distinctHeroes,
  emitTauriEvent,
  fails,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";
import { champCell } from "./roster";

const KAEL = 1001;

/** plaCast's made-up packs, as the mocked backend hands bytes over. */
const triangle = (forms: number, color: [number, number, number]) =>
  bytes(trianglePack(forms, color));
const floor = () => bytes(floorPack());

const PACKS = {
  champion_model: byArg("form", {
    0: triangle(2, [1, 0, 0]),
    1: triangle(2, [0, 0, 1]),
  }),
  champion_scene: fails("not here"),
};

async function openModel(page: Page, more: Record<string, unknown>) {
  await mockTauri(page, { overrides: { ...distinctHeroes(), ...more } });
  await page.goto("/");
  await openPage(page, "Index");
  await page.getByText("Kael").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "3D model" }).click();
  const dialog = page.getByRole("dialog");
  return { dialog, canvas: dialog.getByRole("img", { name: "3D model of Kael" }) };
}

test("a champion's model is drawn, turns, goes back and has its second form", async ({ page }) => {
  const { dialog, canvas } = await openModel(page, PACKS);
  await expect(canvas).toHaveAttribute("data-ready", "true");
  // PACKS has no scene: the switch says so, not that the model is missing.
  await dialog.getByRole("button", { name: "Background", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("can't show this background");
  // Standing still, two pictures of one view are the same picture.
  const motion = dialog.getByRole("button", { name: "Motion" });
  if ((await motion.getAttribute("aria-pressed")) === "true") await motion.click();
  // The hover of a control lies over the picture: the mouse waits outside.
  const look = async () => {
    await page.mouse.move(1, 1);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    // The focus ring comes and goes with the last input's kind.
    const picture = await canvas.screenshot({
      style: "canvas { outline: none !important; box-shadow: none !important }",
    });
    return createHash("sha1").update(picture).digest("hex");
  };
  // The dialog fades in: the first picture counts once it stays the same.
  let front = "";
  await expect.poll(async () => front === (front = await look())).toBe(true);

  await canvas.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(look).not.toBe(front);
  await dialog.getByRole("button", { name: "Reset the view" }).click();
  await canvas.focus();
  await expect.poll(look).toBe(front);

  // Fetched for the form picked, and drawn in its own colour.
  await dialog.getByRole("button", { name: "Second" }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "champion_model")
        .map((c) => [c.args.typeId, c.args.form]),
    )
    .toContainEqual([KAEL, 1]);
  await expect(canvas).toHaveAttribute("data-ready", "true");
  await expect.poll(look).not.toBe(front);
});

test("a model standing still is drawn only when something changes", async ({ page }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    // Called once per picture, whatever the picture takes to draw.
    const was = gl.clearColor;
    const counter = window as unknown as { __drawn: number };
    counter.__drawn = 0;
    gl.clearColor = function (...args) {
      counter.__drawn++;
      was.apply(this, args);
    };
  });
  const { dialog, canvas } = await openModel(page, PACKS);
  await expect(canvas).toHaveAttribute("data-ready", "true");
  const drawn = () => page.evaluate(() => (window as unknown as { __drawn: number }).__drawn);
  /** How many pictures the next ten frames bring. */
  const inTenFrames = async () => {
    const before = await drawn();
    await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
    });
    return (await drawn()) - before;
  };
  const motion = dialog.getByRole("button", { name: "Motion" });
  if ((await motion.getAttribute("aria-pressed")) !== "true") await motion.click();
  await expect.poll(inTenFrames).toBeGreaterThan(5);
  await motion.click();
  await expect.poll(inTenFrames).toBe(0);
  const before = await drawn();
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(drawn).toBe(before + 1);
});

test("a champion whose files are not on this PC keeps the portrait and says why", async ({
  page,
}) => {
  const { dialog, canvas } = await openModel(page, {
    ...PACKS,
    champion_model: fails(JSON.stringify({ key: BACKEND_MSG.MODEL_NOT_HERE })),
  });
  await expect(dialog.getByRole("status")).toContainText("Open the champion in the game once");
  await expect(canvas).not.toHaveAttribute("data-ready", "true");
});

test("a wide Index shows the champion you select beside the list", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...distinctHeroes(), ...PACKS } });
  await page.goto("/");
  await openPage(page, "Index");
  // No empty panel: it opens with the first pick, and the list stays put.
  const row = page.getByText("Kael").first();
  await expect(row).toBeVisible();
  await expect(page.getByText("Select a champion to see them here")).toHaveCount(0);
  const before = await row.boundingBox();
  await row.click();
  const canvas = page.getByRole("img", { name: "3D model of Kael" });
  await expect(canvas).toHaveAttribute("data-ready", "true");
  await expect(page.getByRole("button", { name: "Second" })).toBeVisible();
  expect(await row.boundingBox()).toEqual(before);
  expect(await pageOverflow(canvas)).toBe(0);

  // A walk by key reads only the champion it rests on, a menu's too.
  const reads = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "champion_model")
      .map((c) => c.args.typeId);
  expect(await reads()).toEqual([KAEL]);
  // The three keys in one task of the page: pressed one by one from here, a
  // busy machine let a gap outlast the rest time and read where it passed.
  await page.evaluate(() => {
    for (const key of ["End", "Home", "End"]) {
      const at = document.activeElement ?? document.body;
      at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      at.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }));
    }
  });
  await expect(canvas).toHaveCount(0);
  await expect.poll(async () => (await reads()).length).toBe(2);
  await row.click({ button: "right" });
  const menu = page.getByRole("menuitem", { name: "3D model" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-ready", "true");

  // No room beside the table: the list has the page to itself, nothing is read.
  await page.setViewportSize({ width: 1100, height: 750 });
  await expect(canvas).toHaveCount(0);
});

test("the skills window of a champion of yours leads to the model", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), ...PACKS } });
  await page.goto("/");
  await openPage(page, "Champions");
  await champCell(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Skills" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "3D model" }).click();
  await expect(page.getByRole("img", { name: "3D model of Kael" })).toHaveAttribute(
    "data-ready",
    "true",
  );
});

// PACKS has no scene: the background asked for by default is only left out.
test("the agent tool answers with the model as a picture, without a scene too", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), ...PACKS } });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: {
      name: "ruestmeister.call",
      arguments: { name: "champions.model", args: { typeId: KAEL } },
    },
    elicit: false,
  });
  const reply = async () =>
    (await readInvokeLog(page)).find((c) => c.command === "agent_reply")?.args.result as
      { content: { type: string; data?: string }[] } | undefined;
  await expect.poll(async () => (await reply())?.content[0]?.type).toBe("image");
  // "iVBOR" is how every PNG starts in base64.
  expect((await reply())!.content[0]!.data).toMatch(/^iVBOR/);
});

test("the random button brings another place, and resetting the view the own one", async ({
  page,
}) => {
  const { dialog, canvas } = await openModel(page, { ...PACKS, champion_scene: floor() });
  await expect(canvas).toHaveAttribute("data-ready", "true");
  const asked = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "champion_scene")
      .map((c) => c.args.scene);
  expect(await asked()).not.toContainEqual(expect.any(String));
  const background = dialog.getByRole("button", { name: "Background", exact: true });
  const mix = dialog.getByRole("button", { name: "Random background and move" });
  await background.click();
  await expect(background).toHaveAttribute("aria-pressed", "false");
  await mix.click();
  // The press shows a place, whatever the switch said before.
  await expect(background).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: "Motion" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await mix.click();
  const places = async () => (await asked()).filter((s) => typeof s === "string");
  await expect.poll(async () => (await places()).length).toBe(2);
  const [first, second] = await places();
  expect(second, "never the same place twice in a row").not.toBe(first);
  await dialog.getByRole("button", { name: "Reset the view" }).click();
  await expect(canvas).toHaveAttribute("data-ready", "true");
});
