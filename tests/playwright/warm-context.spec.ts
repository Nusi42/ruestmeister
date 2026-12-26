/**
 * The warm context (`fixtures.ts`, `docs/testing.md`): a test after another
 * in the same worker finds none of what the first one stored, and its own
 * viewport. Serial, so both run in one worker, one after the other.
 */
import { expect, test } from "./fixtures";

test.describe.configure({ mode: "serial" });

// Any document of the app's origin will do; the icon loads no bundle.
const ORIGIN_PAGE = "/app-icon.png";

test("the first test stores a value and a cookie", async ({ page, context, baseURL }) => {
  await page.goto(ORIGIN_PAGE);
  await page.evaluate(() => localStorage.setItem("ruestmeister.warm", "left behind"));
  await context.addCookies([{ name: "warm", value: "left behind", url: baseURL! }]);
  expect(await page.evaluate(() => localStorage.getItem("ruestmeister.warm"))).toBe("left behind");
});

test.describe(() => {
  test.use({ viewport: { width: 900, height: 700 } });
  test("the next test finds neither, at its own viewport", async ({ page, context }) => {
    await page.goto(ORIGIN_PAGE);
    expect(await page.evaluate(() => localStorage.getItem("ruestmeister.warm"))).toBeNull();
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([900, 700]);
  });
});
