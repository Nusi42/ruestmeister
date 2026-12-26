/**
 * THE PACE GRAPH'S OWN WINDOW: the Turns card's graph,
 * made large. It draws what the main window hands it (`PACE_DATA_EVENT`),
 * asks for that once loaded (`PACE_READY_EVENT`), and carries a camera.
 * In a browser it is `/?window=pace`, the way the search-tree window is.
 */
import { expect, test } from "./fixtures";
import { PACE_DATA_EVENT } from "../../src/appEvents";
import { emitTauriEvent, mockTauri } from "./tauri-mock";

const series = {
  keys: ["0:1"],
  points: [
    { turn: 0, boss: 0, ours: 0, dealt: [0], healed: [0] },
    { turn: 1, boss: 0, ours: 1, dealt: [1000], healed: [0] },
    { turn: 2, boss: 1, ours: 1, dealt: [1000], healed: [0] },
    { turn: 3, boss: 1, ours: 2, dealt: [4000], healed: [0] },
  ],
  marks: [],
};

test("the window waits for a battle, then draws the graph it is handed", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 560 });
  await mockTauri(page);
  await page.goto("/?window=pace");
  await expect(page.getByText("Waiting for a battle to show")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy a picture of the graph" })).toBeDisabled();

  await emitTauriEvent(page, PACE_DATA_EVENT, {
    series,
    champs: [{ key: "0:1", name: "Lady Mikage" }],
    stageId: null,
    kind: null,
    allCap: 1500,
    title: "Mountain King",
  });
  await expect(page.getByText("Mountain King")).toBeVisible();
  const graph = page.getByRole("img", { name: "The battle so far, turn by turn" });
  await expect(graph).toBeVisible();
  // The window is the room the graph grows into: taller than the card's.
  expect((await graph.boundingBox())!.height).toBeGreaterThan(300);
  await expect(page.getByRole("button", { name: "Copy a picture of the graph" })).toBeEnabled();
});
