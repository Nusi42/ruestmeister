/**
 * Add-ons (`src/modules.ts`): one that fits is run with the app's parts before
 * the first render; one made for another version, and one that fails, leave the
 * app as it was.
 */
import { expect, test, type Page } from "./fixtures";
import { openSettingsTab } from "./nav";
import { mockTauri, readInvokeLog } from "./tauri-mock";

const file = (name: string, code: string | null) => ({ name, version: "1.2.0", code });
async function open(page: Page, files: ReturnType<typeof file>[]) {
  await mockTauri(page, { overrides: { module_files: files } });
  await page.goto("/");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
  const box = page.getByRole("dialog");
  await expect(box.getByRole("button", { name: "Close" })).toBeVisible();
  return box;
}

test("one that fits runs with the app's parts", async ({ page }) => {
  const box = await open(page, [
    file(
      "demo",
      `export default ({ kit, react, jsx }) => {
        const own = new (class extends kit.MoveAdvisor {})();
        kit.provide({ moveAdvisor: own });
        const text = [own.offered(false), !!react.useState].join();
        kit.setAboutFooter(jsx.jsx("p", { children: text }));
      };`,
    ),
  ]);
  await expect(box.getByText("true,true")).toBeVisible();
});

test("any other leaves the app as it was", async ({ page }) => {
  const box = await open(page, [
    file("old-demo", null),
    file(
      "broken-demo",
      `export default ({ kit }) => { kit.setAboutFooter("half-demo"); throw new Error("no"); };`,
    ),
  ]);
  await expect(box.getByText(/old-demo|broken-demo|half-demo/)).toHaveCount(0);
  await expect(box.getByText("1.2.0")).toHaveCount(0);
});

test("one whose answer throws later is answered by the app itself", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      module_files: [
        file(
          "demo",
          `export default ({ kit }) => kit.provide({
            moveAdvisor: new (class extends kit.MoveAdvisor {
              settings() { throw new Error("no"); }
            })(),
          });`,
        ),
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");
  await expect(page.getByText("Time per turn in PvE", { exact: true })).toBeVisible();
});

test("what an add-on saves outlives an edit in the open Settings", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      module_files: [
        file(
          "demo",
          `export default ({ kit, jsx }) => {
            const Save = () => {
              const save = kit.useSaveModuleSetting();
              return jsx.jsx("button", { onClick: () => save("demo", 1), children: "Save demo" });
            };
            kit.setAboutFooter(jsx.jsx(Save, {}));
          };`,
        ),
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");
  await page.getByRole("button", { name: /^About Rüstmeister/ }).click();
  await page.getByRole("button", { name: "Save demo" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const time = page
    .getByText("Time per turn in PvE", { exact: true })
    .locator("xpath=../..")
    .getByRole("spinbutton");
  await time.fill("45");
  await time.press("Enter");
  await expect
    .poll(async () => {
      const last = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1);
      const c = last?.args.config as { ext?: unknown; battle_model?: { pve_budget_ms: number } };
      return [c?.battle_model?.pve_budget_ms, c?.ext];
    })
    .toEqual([45_000, { demo: 1 }]);
});
