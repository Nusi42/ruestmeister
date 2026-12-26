// The camera's picture, read back in a spec (`ShotButton`): Shift-click
// saves instead of copying, the mock logs the bytes, the page decodes them.
import { expect, type Page } from "./fixtures";
import { readInvokeLog } from "./tauri-mock";

/** The picture `button` saves: its height and its top-left pixel. */
export async function picture(page: Page, button: RegExp) {
  const saves = async () => (await readInvokeLog(page)).filter((c) => c.command === "save_export");
  const before = (await saves()).length;
  await page.getByRole("button", { name: button }).click({ modifiers: ["Shift"] });
  await expect.poll(async () => (await saves()).length).toBe(before + 1);
  const b64 = ((await saves()).at(-1)!.args as { dataB64: string }).dataB64;
  return await page.evaluate(async (data) => {
    const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d")!;
    ctx.drawImage(bmp, 0, 0);
    const [r, g, b, a] = ctx.getImageData(2, 2, 1, 1).data;
    return { height: bmp.height, corner: { r, g, b, a } };
  }, b64);
}

export function expectDarkGround(corner: { r: number; g: number; b: number; a: number }) {
  expect(corner.a).toBe(255);
  expect(Math.max(corner.r, corner.g, corner.b)).toBeLessThan(60);
}
