// Live visual pass: drive the RUNNING Rüstmeister dev app over WebView2's CDP
// port and screenshot the main screens — the "look at it" half of a UI
// change, without hand-clicking.
//
// Setup: none — `playwright` comes with the @playwright/test devDependency the
// e2e suite already needs, and this imports from THAT package rather than the
// transitive `playwright-core`. (The pass used to import playwright-core, which
// was installed `--no-save`, so every later `npm i`/`npm uninstall` pruned it
// and the pass died mid-review.)
// Launch the app with the CDP port open, then run the pass:
//   $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9333"
//   npm run tauri dev
//   node dev/visual-pass.mjs <outDir> [port]
//
// Prints one PNG per screen plus any webview console errors — a blank
// frame or an error list is a failed pass, not a passed one.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const outDir = process.argv[2] ?? "visual-pass-shots";
const port = process.argv[3] ?? "9333";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
let page = null;
for (const ctx of browser.contexts()) {
  for (const p of ctx.pages()) {
    console.log("page:", p.url());
    if (p.url().includes(":1420")) page = p;
  }
}
if (!page) {
  console.log("no app page found — is the dev app running with the CDP port?");
  process.exit(1);
}
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text().slice(0, 300));
});

// A dev session's HMR bursts can leave the document parked in readyState
// "interactive" — screenshots then hang on "waiting for fonts". A fresh
// load makes the pass deterministic.
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1000);

const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(outDir, name + ".png") });
  console.log("shot:", name);
};
const nav = (label) => page.getByText(label, { exact: true }).first().click();
/** Wait until the screen shows real content (loading states resolve). */
const settle = (pattern) =>
  page
    .getByText(pattern)
    .first()
    .waitFor({ timeout: 30_000 })
    .catch((e) => console.log("settle:", String(e).slice(0, 100)));

await shot("00-home");
await nav("Champions");
await settle(/\d+ champions|Sync your account/);
await shot("01-champions");
await nav("Gear");
await settle(/\d+ pieces|Sync your account/);
await shot("02-gear");
await nav("Optimizer");
await settle(/Reachable|Sync your account/);
await shot("03-optimizer-stats");
// The champion PICKER DIALOG — the champ table's other variant. It shares
// every row with the Champions page, so a header change that looks right on
// the page can still be wrong here; the pass must see both.
try {
  await page
    .locator("button")
    .filter({ hasText: /Lv \d+|Pick a champion/ })
    .first()
    .click();
  await page.getByRole("dialog").waitFor({ timeout: 10_000 });
  await shot("03b-champ-picker-dialog");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
} catch (e) {
  console.log("champ picker:", String(e).slice(0, 120));
}
// Unfold the Stats table's sheet columns (the chevron in the Current header).
try {
  await page.getByRole("button", { name: "sheet columns" }).click();
  await shot("04-stats-sheet-open");
} catch (e) {
  console.log("chevron:", String(e).slice(0, 120));
}
await page.getByRole("tab", { name: "Sets" }).click();
await settle(/Scaling sets/);
await shot("04b-sets");
await page.getByRole("tab", { name: "Slots" }).click();
await settle(/worn piece kept|searched/);
await shot("04c-slots");
await page.getByRole("tab", { name: "Scenario" }).click();
await settle(/Shield at cast/);
await shot("05-scenario");
// The status-effect picker popover (full catalogue + in-game icons).
try {
  await page.getByRole("button", { name: "+ Add" }).first().click();
  await shot("05a-scenario-effects-popover");
  await page.keyboard.press("Escape");
} catch (e) {
  console.log("effects popover:", String(e).slice(0, 120));
}
// Each source card carries its own effect rows now — bring the lower
// cards (Masteries table, Blessing & relic) into view.
try {
  await page.getByText("Blessing & relic").first().scrollIntoViewIfNeeded();
  await shot("05b-scenario-effects");
} catch (e) {
  console.log("effects scroll:", String(e).slice(0, 120));
}
await page.getByRole("tab", { name: "Glyphs" }).click();
await settle(/real glyph values already count/);
await shot("05c-glyphs");
// The gear pool + upgrade cards live on the Slots tab now; the Pieces tab
// is the run's piece verdicts.
await page.getByRole("tab", { name: "Slots & Pool" }).click();
await settle(/Gear pool/);
await shot("06-slots-pool");
await page.getByRole("tab", { name: "Pieces" }).click();
await settle(/Pieces for this run/);
await shot("06b-pieces");
await nav("Settings");
await settle(/Launch mode/);
await shot("07-settings");
console.log("console errors:", errors.length);
for (const e of errors.slice(0, 8)) console.log("  ", e);
await browser.close();
